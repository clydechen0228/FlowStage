import { readModelConfiguration } from './modelService';
import type { AspectRatio } from '../shared/studioTypes';

export type ExternalMcpSlot = 'veoUrl' | 'nanobananaUrl' | 'lyriaUrl' | 'chirp3Url' | 'avtoolUrl';

export interface ExternalMcpToolSummary {
  name: string;
  description?: string;
}

export interface ExternalMcpProbeResult {
  ok: boolean;
  url: string;
  serverName?: string;
  serverVersion?: string;
  tools: ExternalMcpToolSummary[];
  latencyMs: number;
  error?: string;
}

interface CachedTools {
  fetchedAt: number;
  tools: ExternalMcpToolSummary[];
}

const toolListCache = new Map<string, CachedTools>();
const TOOL_CACHE_TTL_MS = 60_000;

function validateHttpUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) throw new Error('MCP_URL_EMPTY');
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('MCP_URL_PROTOCOL_UNSUPPORTED');
  }
  return parsed;
}

/**
 * Parses either a standard JSON-RPC response or a Streamable HTTP SSE response (`text/event-stream`).
 */
async function parseMcpHttpResponse(resp: Response): Promise<any> {
  const ct = (resp.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/event-stream')) {
    const raw = await resp.text();
    const lines = raw.split(/\r?\n/);
    let lastJson: any = null;
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload);
        if (parsed && (parsed.result !== undefined || parsed.error !== undefined)) {
          lastJson = parsed;
        }
      } catch {
        // Ignore non-JSON SSE heartbeats
      }
    }
    if (!lastJson) throw new Error('MCP_SSE_EMPTY_RESPONSE');
    return lastJson;
  }
  return await resp.json();
}

async function sendMcpJsonRpc(
  url: string,
  method: string,
  params: Record<string, unknown>,
  opts: { sessionId?: string; timeoutMs?: number } = {},
): Promise<{ body: any; sessionId?: string }> {
  const parsedUrl = validateHttpUrl(url);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (opts.sessionId) {
    headers['Mcp-Session-Id'] = opts.sessionId;
  }

  const resp = await fetch(parsedUrl, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: `fs_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      method,
      params,
    }),
  });

  if (!resp.ok) {
    throw new Error(`MCP_HTTP_${resp.status}`);
  }

  const nextSessionId = resp.headers.get('mcp-session-id') || opts.sessionId;
  const body = await parseMcpHttpResponse(resp);
  if (body?.error) {
    throw new Error(`MCP_RPC_ERROR:${body.error.message || body.error.code || 'UNKNOWN'}`);
  }
  return { body, sessionId: nextSessionId || undefined };
}

export async function probeExternalMcp(url: string): Promise<ExternalMcpProbeResult> {
  const started = Date.now();
  try {
    validateHttpUrl(url);
    let sessionId: string | undefined;
    let serverName: string | undefined;
    let serverVersion: string | undefined;

    try {
      const init = await sendMcpJsonRpc(
        url,
        'initialize',
        {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'flowstage-studio-client', version: '1.0.0' },
        },
        { timeoutMs: 12_000 },
      );
      sessionId = init.sessionId;
      serverName = init.body?.result?.serverInfo?.name;
      serverVersion = init.body?.result?.serverInfo?.version;
    } catch {
      // Some lightweight JSON-RPC MCP proxies skip `initialize` and accept `tools/list` directly.
    }

    const list = await sendMcpJsonRpc(url, 'tools/list', {}, { sessionId, timeoutMs: 15_000 });
    const rawTools = Array.isArray(list.body?.result?.tools) ? list.body.result.tools : [];
    const tools: ExternalMcpToolSummary[] = rawTools
      .filter((t: any) => t && typeof t.name === 'string')
      .map((t: any) => ({
        name: String(t.name),
        description: typeof t.description === 'string' ? t.description : undefined,
      }));

    toolListCache.set(url.trim(), { fetchedAt: Date.now(), tools });

    return {
      ok: true,
      url: url.trim(),
      serverName,
      serverVersion,
      tools,
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    return {
      ok: false,
      url: url.trim(),
      tools: [],
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'MCP_PROBE_FAILED',
    };
  }
}

async function discoverTools(url: string): Promise<ExternalMcpToolSummary[]> {
  const cached = toolListCache.get(url.trim());
  if (cached && Date.now() - cached.fetchedAt < TOOL_CACHE_TTL_MS) {
    return cached.tools;
  }
  const probe = await probeExternalMcp(url);
  if (!probe.ok) throw new Error(probe.error || 'MCP_DISCOVERY_FAILED');
  return probe.tools;
}

function pickToolName(tools: ExternalMcpToolSummary[], patterns: RegExp[]): string | null {
  for (const rx of patterns) {
    const found = tools.find((t) => rx.test(t.name));
    if (found) return found.name;
  }
  return tools[0]?.name || null;
}

async function extractBinaryFromMcpResult(
  result: any,
  defaultMime: string,
): Promise<{ bytes: Buffer; mimeType: string; text?: string } | null> {
  const blocks = Array.isArray(result?.content) ? result.content : [];
  let textSummary = '';

  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue;

    // 1. Standard MCP image / audio content block: { type: 'image'|'audio', data: base64, mimeType }
    if (typeof block.data === 'string' && block.data.length > 64) {
      return {
        bytes: Buffer.from(block.data, 'base64'),
        mimeType: typeof block.mimeType === 'string' ? block.mimeType : defaultMime,
      };
    }

    // 2. Embedded resource block: { type: 'resource', resource: { blob, mimeType, uri } }
    if (block.resource && typeof block.resource.blob === 'string' && block.resource.blob.length > 64) {
      return {
        bytes: Buffer.from(block.resource.blob, 'base64'),
        mimeType: typeof block.resource.mimeType === 'string' ? block.resource.mimeType : defaultMime,
      };
    }

    // 3. Text block containing JSON, data URI, or downloadable HTTP(S) media URL
    if (block.type === 'text' && typeof block.text === 'string') {
      textSummary += (textSummary ? '\n' : '') + block.text;

      // Data URI inside text
      const dataUri = /data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=]{64,})/.exec(block.text);
      if (dataUri) {
        return {
          bytes: Buffer.from(dataUri[2], 'base64'),
          mimeType: dataUri[1] || defaultMime,
          text: textSummary,
        };
      }

      // JSON payload inside text
      try {
        const parsed = JSON.parse(block.text);
        const b64 =
          parsed?.videoBase64 ||
          parsed?.imageBase64 ||
          parsed?.audioBase64 ||
          parsed?.bytesBase64Encoded ||
          parsed?.data;
        if (typeof b64 === 'string' && b64.length > 64) {
          return {
            bytes: Buffer.from(b64, 'base64'),
            mimeType: typeof parsed?.mimeType === 'string' ? parsed.mimeType : defaultMime,
            text: textSummary,
          };
        }
        const mediaUrl = parsed?.videoUrl || parsed?.imageUrl || parsed?.audioUrl || parsed?.url || parsed?.uri;
        if (typeof mediaUrl === 'string' && /^https?:\/\//i.test(mediaUrl)) {
          const resp = await fetch(mediaUrl, { signal: AbortSignal.timeout(60_000) });
          if (resp.ok) {
            return {
              bytes: Buffer.from(await resp.arrayBuffer()),
              mimeType: resp.headers.get('content-type') || defaultMime,
              text: textSummary,
            };
          }
        }
      } catch {
        // Not JSON; check for bare HTTP URL to media
        const bareUrl = /(https?:\/\/[^\s"'<>]+\.(?:mp4|png|jpe?g|webp|mp3|wav)(?:\?[^\s"'<>]*)?)/i.exec(block.text);
        if (bareUrl) {
          const resp = await fetch(bareUrl[1], { signal: AbortSignal.timeout(60_000) });
          if (resp.ok) {
            return {
              bytes: Buffer.from(await resp.arrayBuffer()),
              mimeType: resp.headers.get('content-type') || defaultMime,
              text: textSummary,
            };
          }
        }
      }
    }
  }

  return null;
}

export async function callExternalMcpTool(
  url: string,
  toolName: string,
  args: Record<string, unknown>,
  timeoutMs = 180_000,
): Promise<any> {
  let sessionId: string | undefined;
  try {
    const init = await sendMcpJsonRpc(
      url,
      'initialize',
      {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'flowstage-studio-client', version: '1.0.0' },
      },
      { timeoutMs: 12_000 },
    );
    sessionId = init.sessionId;
  } catch {
    // Allow stateless MCP endpoints
  }

  const call = await sendMcpJsonRpc(
    url,
    'tools/call',
    { name: toolName, arguments: args },
    { sessionId, timeoutMs },
  );
  return call.body?.result;
}

export function getExternalMcpUrl(slot: ExternalMcpSlot): string {
  const cfg = readModelConfiguration().configuration.externalMcp;
  return (cfg?.[slot] || '').trim();
}

export async function invokeExternalMcpImageOrNull(input: {
  prompt: string;
  aspectRatio: AspectRatio;
}): Promise<{ bytes: Buffer; mimeType: string; model: string; sourceMode: 'live_ai' } | null> {
  const url = getExternalMcpUrl('nanobananaUrl');
  if (!url) return null;
  try {
    const tools = await discoverTools(url);
    const toolName = pickToolName(tools, [
      /nanobanana/i,
      /imagen.*t2i/i,
      /generate.*image/i,
      /image/i,
    ]);
    if (!toolName) return null;
    const result = await callExternalMcpTool(
      url,
      toolName,
      { prompt: input.prompt, aspect_ratio: input.aspectRatio, aspectRatio: input.aspectRatio },
      120_000,
    );
    const media = await extractBinaryFromMcpResult(result, 'image/png');
    if (!media) return null;
    return {
      bytes: media.bytes,
      mimeType: media.mimeType,
      model: `external-mcp:${toolName}`,
      sourceMode: 'live_ai',
    };
  } catch (err) {
    console.warn('[ExternalMCP:nanobanana] Fallback to configured provider:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

export async function invokeExternalMcpVideoOrNull(input: {
  prompt: string;
  aspectRatio: AspectRatio;
  durationSec: number;
  startFrame?: { bytes: Buffer; mimeType: string };
}): Promise<{ bytes: Buffer; model: string; sourceMode: 'live_ai' } | null> {
  const url = getExternalMcpUrl('veoUrl');
  if (!url) return null;
  try {
    const tools = await discoverTools(url);
    const toolName = input.startFrame
      ? pickToolName(tools, [/veo.*i2v/i, /image.*to.*video/i, /veo/i, /video/i])
      : pickToolName(tools, [/veo.*t2v/i, /text.*to.*video/i, /veo/i, /video/i]);
    if (!toolName) return null;
    const args: Record<string, unknown> = {
      prompt: input.prompt,
      aspect_ratio: input.aspectRatio,
      aspectRatio: input.aspectRatio,
      duration: Math.max(4, Math.min(8, Math.round(input.durationSec))),
    };
    if (input.startFrame) {
      args.image_base64 = input.startFrame.bytes.toString('base64');
      args.mime_type = input.startFrame.mimeType;
    }
    const result = await callExternalMcpTool(url, toolName, args, 240_000);
    const media = await extractBinaryFromMcpResult(result, 'video/mp4');
    if (!media) return null;
    return {
      bytes: media.bytes,
      model: `external-mcp:${toolName}`,
      sourceMode: 'live_ai',
    };
  } catch (err) {
    console.warn('[ExternalMCP:veo] Fallback to configured provider:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

export async function invokeExternalMcpTtsOrNull(input: {
  text: string;
  voiceId: string;
}): Promise<{ bytes: Buffer; mimeType: string; model: string; sourceMode: 'live_ai' } | null> {
  const url = getExternalMcpUrl('chirp3Url');
  if (!url) return null;
  try {
    const tools = await discoverTools(url);
    const toolName = pickToolName(tools, [/chirp/i, /tts/i, /speech/i, /voice/i, /audio/i]);
    if (!toolName) return null;
    const result = await callExternalMcpTool(
      url,
      toolName,
      { text: input.text, voice_name: input.voiceId, voice: input.voiceId },
      90_000,
    );
    const media = await extractBinaryFromMcpResult(result, 'audio/mpeg');
    if (!media) return null;
    return {
      bytes: media.bytes,
      mimeType: media.mimeType,
      model: `external-mcp:${toolName}`,
      sourceMode: 'live_ai',
    };
  } catch (err) {
    console.warn('[ExternalMCP:chirp3] Fallback to configured provider:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

export async function invokeExternalMcpMusicOrNull(input: {
  prompt: string;
  durationSec: number;
}): Promise<{ bytes: Buffer; mimeType: string; model: string; sourceMode: 'live_ai' } | null> {
  const url = getExternalMcpUrl('lyriaUrl');
  if (!url) return null;
  try {
    const tools = await discoverTools(url);
    const toolName = pickToolName(tools, [/lyria/i, /music/i, /score/i, /audio/i]);
    if (!toolName) return null;
    const result = await callExternalMcpTool(
      url,
      toolName,
      { prompt: input.prompt, duration: Math.round(input.durationSec) },
      180_000,
    );
    const media = await extractBinaryFromMcpResult(result, 'audio/mpeg');
    if (!media) return null;
    return {
      bytes: media.bytes,
      mimeType: media.mimeType,
      model: `external-mcp:${toolName}`,
      sourceMode: 'live_ai',
    };
  } catch (err) {
    console.warn('[ExternalMCP:lyria] Fallback to configured provider:', err instanceof Error ? err.message : String(err));
    return null;
  }
}
