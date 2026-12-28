import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { FFMPEG_BIN } from './ffmpegBin';
import {
  getSelectedProfile,
  readModelConfiguration,
  resolveModelKey,
  resolveModelUrl,
  trackedModelCall,
} from './modelService';
import {
  buildSrtFromSentences,
  probeMediaDuration,
  renderStudioConceptPlatePng,
  synthesizeProceduralScoreMp3,
} from './mediaRenderer';
import {
  invokeExternalMcpImageOrNull,
  invokeExternalMcpMusicOrNull,
  invokeExternalMcpTtsOrNull,
  invokeExternalMcpVideoOrNull,
} from './mcpClient';
import { isOpenAiCompatProvider, isVertexProvider, type ModelFeature, type ModelProfile } from '../shared/modelConfig';
import type { AspectRatio, MusicMoodId } from '../shared/studioTypes';

const execFileAsync = promisify(execFile);

export function hasLiveCredentials(profile: ModelProfile): boolean {
  const key = resolveModelKey(profile);
  if (isVertexProvider(profile.provider)) {
    const project = profile.gcpProject || process.env.GOOGLE_CLOUD_PROJECT || '';
    return Boolean(project && (key || process.env.GOOGLE_APPLICATION_CREDENTIALS));
  }
  if (isOpenAiCompatProvider(profile.provider)) {
    const url = resolveModelUrl(profile);
    return Boolean(url && (key || profile.provider === 'openai_image'));
  }
  return Boolean(key);
}

async function callSingleTextProfile(
  feature: ModelFeature,
  profile: ModelProfile & { configurationVersion?: number },
  systemInstruction: string,
  userPrompt: string,
  opts: { json?: boolean; temperature?: number; maxOutputTokens?: number },
): Promise<{ text: string; model: string; provider: string }> {
  return trackedModelCall(feature, profile, async () => {
    const key = resolveModelKey(profile);
    const baseUrl = resolveModelUrl(profile);

    if (isOpenAiCompatProvider(profile.provider)) {
      if (!baseUrl) throw Object.assign(new Error('OPENAI_BASE_URL_MISSING'), { code: 'OPENAI_BASE_URL_MISSING' });
      const endpoint = new URL(baseUrl.replace(/\/$/, '') + '/chat/completions');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (key) headers.Authorization = `Bearer ${key}`;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(90000),
        body: JSON.stringify({
          model: profile.model,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userPrompt },
          ],
          temperature: opts.temperature ?? 0.55,
          ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
          ...(opts.maxOutputTokens ? { max_tokens: opts.maxOutputTokens } : {}),
        }),
      });
      if (!resp.ok) throw Object.assign(new Error(`OPENAI_HTTP_${resp.status}`), { status: resp.status });
      const body = (await resp.json()) as any;
      const text = body?.choices?.[0]?.message?.content || '';
      if (!text.trim()) throw Object.assign(new Error('TEXT_EMPTY'), { code: 'TEXT_EMPTY' });
      return { text, model: profile.model, provider: profile.provider, usage: body.usage };
    }

    if (isVertexProvider(profile.provider)) {
      const project = profile.gcpProject || process.env.GOOGLE_CLOUD_PROJECT || '';
      const location = profile.gcpLocation || process.env.GOOGLE_CLOUD_LOCATION || 'us-central1';
      if (!project) throw Object.assign(new Error('VERTEX_PROJECT_MISSING'), { code: 'VERTEX_PROJECT_MISSING' });

      if (key) {
        // Explicit online Bearer Access Token via Vertex AI REST endpoint
        const url = `https://${location}-aiplatform.googleapis.com/v1/projects/${encodeURIComponent(project)}/locations/${encodeURIComponent(location)}/publishers/google/models/${encodeURIComponent(profile.model)}:generateContent`;
        const resp = await fetch(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(90000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: {
              temperature: opts.temperature ?? 0.55,
              ...(opts.json ? { responseMimeType: 'application/json' } : {}),
              ...(opts.maxOutputTokens ? { maxOutputTokens: opts.maxOutputTokens } : {}),
            },
          }),
        });
        if (!resp.ok) throw Object.assign(new Error(`VERTEX_HTTP_${resp.status}`), { status: resp.status });
        const body = (await resp.json()) as any;
        const text = body?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('') || '';
        if (!text.trim()) throw Object.assign(new Error('TEXT_EMPTY'), { code: 'TEXT_EMPTY' });
        return { text, model: profile.model, provider: profile.provider, usageMetadata: body.usageMetadata };
      }

      const ai = new GoogleGenAI({ vertexai: true, project, location });
      const res = await ai.models.generateContent({
        model: profile.model,
        contents: userPrompt,
        config: {
          systemInstruction,
          temperature: opts.temperature ?? 0.55,
          ...(opts.json ? { responseMimeType: 'application/json' } : {}),
          ...(opts.maxOutputTokens ? { maxOutputTokens: opts.maxOutputTokens } : {}),
        },
      });
      const text = res.text || '';
      if (!text.trim()) throw Object.assign(new Error('TEXT_EMPTY'), { code: 'TEXT_EMPTY' });
      return { text, model: profile.model, provider: profile.provider, usageMetadata: res.usageMetadata };
    }

    // Google AI Studio
    if (!key) throw Object.assign(new Error('GEMINI_API_KEY_MISSING'), { code: 'GEMINI_API_KEY_MISSING' });
    const ai = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        timeout: 90000,
        ...(baseUrl ? { baseUrl } : {}),
      },
    });
    const res = await withTransientRetry(() =>
      ai.models.generateContent({
        model: profile.model,
        contents: userPrompt,
        config: {
          systemInstruction,
          temperature: opts.temperature ?? 0.55,
          ...(opts.json ? { responseMimeType: 'application/json' } : {}),
          ...(opts.maxOutputTokens ? { maxOutputTokens: opts.maxOutputTokens } : {}),
        },
      }),
    );
    const text = res.text || '';
    if (!text.trim()) throw Object.assign(new Error('TEXT_EMPTY'), { code: 'TEXT_EMPTY' });
    return { text, model: profile.model, provider: profile.provider, usageMetadata: res.usageMetadata };
  });
}

function isTransientCapacityError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const status = (err as any)?.status || (err as any)?.code;
  return (
    status === 503 ||
    status === 429 ||
    /\b(503|429)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|try again later/i.test(msg)
  );
}

async function withTransientRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxAttempts || !isTransientCapacityError(err)) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 1200 * attempt));
    }
  }
  throw lastErr;
}

export async function invokeTextOrNull(
  feature: ModelFeature,
  systemInstruction: string,
  userPrompt: string,
  opts: { json?: boolean; temperature?: number; maxOutputTokens?: number } = {},
): Promise<{ text: string; model: string; sourceMode: 'live_ai' } | null> {
  const { version, configuration } = readModelConfiguration();
  const primary = configuration.profiles.find((p) => p.id === configuration.bindings[feature]);
  if (!primary || !primary.enabled) return null;

  const candidates: ModelProfile[] = [primary];
  if (primary.fallbackId) {
    const fb = configuration.profiles.find((p) => p.id === primary.fallbackId && p.enabled);
    if (fb) candidates.push(fb);
  }
  // Automatically add gemini-3.1-flash-lite as high-demand (503/429) failover for Gemini AI Studio text profiles
  if (primary.provider === 'gemini_text' && primary.model !== 'gemini-3.1-flash-lite') {
    const lite = configuration.profiles.find(
      (p) => p.provider === 'gemini_text' && p.model === 'gemini-3.1-flash-lite' && p.enabled,
    );
    if (lite && !candidates.some((c) => c.id === lite.id)) {
      candidates.push(lite);
    }
  }

  const runnable = candidates.filter(hasLiveCredentials);
  if (!runnable.length) return null;

  let lastErr: unknown;
  for (const candidate of runnable) {
    try {
      const out = await callSingleTextProfile(
        feature,
        { ...candidate, configurationVersion: version },
        systemInstruction,
        userPrompt,
        opts,
      );
      return { text: out.text, model: out.model, sourceMode: 'live_ai' };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('TEXT_GENERATION_FAILED');
}

export function parseJsonResponse<T = any>(raw: string): T {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

function isSafetyBlockedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /prohibited content|SAFETY|blocked due to|content guidelines|harmful/i.test(msg);
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label}_TIMEOUT_${Math.round(ms / 1000)}S`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function sanitizePromptForSafety(prompt: string): string {
  return (
    prompt
      .replace(
        /\b(blood|bloody|bleeding|gore|kill|killing|murder|shoot|shooting|firing|firearm|gun|gunshot|rifle|tactical|assault|armed|holster|crossbow|weapon|weapons|spear|sword|blade|arrow|arrows|flaming arrows|explosion|explosive|ambush|attack|battlefield|burning)\b/gi,
        (m) => {
          const low = m.toLowerCase();
          if (low.includes('blood')) return 'rainwater';
          if (low.includes('spear') || low.includes('sword') || low.includes('blade')) return 'ornate ceremonial staff';
          if (
            low.includes('crossbow') ||
            low.includes('weapon') ||
            low.includes('gun') ||
            low.includes('rifle') ||
            low.includes('tactical') ||
            low.includes('assault') ||
            low.includes('armed') ||
            low.includes('holster')
          ) {
            return 'antique brass lantern and historical cloak';
          }
          if (low.includes('arrow') || low.includes('firing') || low.includes('shoot')) return 'swift beam of light';
          if (low.includes('ambush') || low.includes('attack')) return 'dramatic standoff';
          if (low.includes('burning')) return 'warm glowing';
          return 'dramatic cinematic';
        },
      )
      .replace(/血渍|鲜血|杀气|杀|放火箭|箭矢|复合重弩|重弩|步枪|开火|枪尖|兵器|战火|持械|战术|突击|砍|刺/g, '古风影视器物与光影') +
    ' (Stylized family-friendly Chinese Song Dynasty historical ink-wash drama animation, peaceful atmospheric cinema lighting, no violence, no weapons.)'
  );
}

export async function invokeImageGeneration(input: {
  prompt: string;
  aspectRatio: AspectRatio;
  referenceImages?: Array<{ bytes: Buffer; mimeType: string }>;
  fallbackMeta: {
    kind: 'character' | 'location' | 'prop' | 'style' | 'keyframe';
    title: string;
    subtitle: string;
    paletteHex?: string[];
    seedIndex?: number;
    comicStyle?: boolean;
  };
}): Promise<{
  bytes: Buffer;
  mimeType: string;
  model: string;
  sourceMode: 'live_ai' | 'local_studio';
  fallbackReason?: string;
}> {
  const mcpImage = await invokeExternalMcpImageOrNull({
    prompt: input.prompt,
    aspectRatio: input.aspectRatio,
  });
  if (mcpImage) return mcpImage;

  const profile = getSelectedProfile('ingredient_image');
  let fallbackReason: string | undefined;

  if (hasLiveCredentials(profile)) {
    const key = resolveModelKey(profile);
    const baseUrl = resolveModelUrl(profile);

    const runImageOnce = async (promptToUse: string) =>
      trackedModelCall('ingredient_image', profile, async () => {
        if (profile.provider === 'openai_image') {
          const endpoint = new URL(baseUrl.replace(/\/$/, '') + '/images/generations');
          const size = input.aspectRatio === '16:9' ? '1280x720' : '720x1280';
          const resp = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(key ? { Authorization: `Bearer ${key}` } : {}),
            },
            signal: AbortSignal.timeout(120000),
            body: JSON.stringify({
              model: profile.model,
              prompt: promptToUse,
              n: 1,
              size,
              response_format: 'b64_json',
            }),
          });
          if (!resp.ok) throw Object.assign(new Error(`IMAGE_HTTP_${resp.status}`), { status: resp.status });
          const body = (await resp.json()) as any;
          const b64 = body?.data?.[0]?.b64_json;
          if (!b64) throw new Error('IMAGE_NO_B64_DATA');
          return {
            bytes: Buffer.from(b64, 'base64'),
            mimeType: 'image/png',
            model: profile.model,
            sourceMode: 'live_ai' as const,
          };
        }

        const ai = isVertexProvider(profile.provider)
          ? new GoogleGenAI({
              vertexai: true,
              project: profile.gcpProject || process.env.GOOGLE_CLOUD_PROJECT || '',
              location: profile.gcpLocation || process.env.GOOGLE_CLOUD_LOCATION || 'us-central1',
            })
          : new GoogleGenAI({
              apiKey: key,
              httpOptions: { apiVersion: 'v1beta', ...(baseUrl ? { baseUrl } : {}) },
            });

        if (profile.model.startsWith('imagen-')) {
          const res = await ai.models.generateImages({
            model: profile.model,
            prompt: promptToUse,
            config: {
              numberOfImages: 1,
              aspectRatio: input.aspectRatio,
              outputMimeType: 'image/png',
            },
          });
          const b64 = res.generatedImages?.[0]?.image?.imageBytes;
          if (!b64) throw new Error('IMAGEN_NO_IMAGE_BYTES');
          return {
            bytes: Buffer.from(b64, 'base64'),
            mimeType: 'image/png',
            model: profile.model,
            sourceMode: 'live_ai' as const,
          };
        }

        // Nano Banana / Gemini Multimodal Image Generation (supports reference ingredient conditioning!)
        const parts: any[] = [];
        for (const ref of (input.referenceImages || []).slice(0, 3)) {
          parts.push({
            inlineData: {
              data: ref.bytes.toString('base64'),
              mimeType: ref.mimeType,
            },
          });
        }
        parts.push({ text: `${promptToUse}\nTarget aspect ratio: ${input.aspectRatio}.` });

        const res = await ai.models.generateContent({
          model: profile.model,
          contents: [{ role: 'user', parts }],
          config: {
            responseModalities: ['IMAGE', 'TEXT'],
          },
        });
        const imgPart = res.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData?.data)?.inlineData;
        if (!imgPart?.data) throw new Error('GEMINI_IMAGE_NO_INLINE_DATA');
        return {
          bytes: Buffer.from(imgPart.data, 'base64'),
          mimeType: imgPart.mimeType || 'image/png',
          model: profile.model,
          sourceMode: 'live_ai' as const,
          usageMetadata: res.usageMetadata,
        };
      });

    try {
      return await runImageOnce(input.prompt);
    } catch (err) {
      if (isSafetyBlockedError(err)) {
        try {
          console.warn('[ImageGen] Safety filter hit, retrying with softened cinematic prompt...');
          return await runImageOnce(sanitizePromptForSafety(input.prompt));
        } catch (retryErr) {
          fallbackReason = `生图触发安全风控，已平滑降级本地图板`;
          console.warn('[ImageGen] Safety retry fallback:', retryErr instanceof Error ? retryErr.message.slice(0, 160) : '');
        }
      } else {
        const msg = err instanceof Error ? err.message : String(err || '');
        if (/\b(429|403|404)\b|RESOURCE_EXHAUSTED|quota|limit:\s*0|billing|NOT_FOUND|PERMISSION_DENIED/i.test(msg)) {
          fallbackReason = `在线生图模型 ${profile.model} 配额受限或未开通计费（429/403），已自动降级为本地工作室概念图板`;
          console.warn('[ImageGen] Quota/billing fallback:', msg.slice(0, 200));
        } else {
          throw err;
        }
      }
    }
  }

  // Deterministic Local Studio Concept Plate when provider key is not configured or Free Tier quota is 0
  const bytes = renderStudioConceptPlatePng({
    aspect: input.aspectRatio,
    ...input.fallbackMeta,
  });
  return {
    bytes,
    mimeType: 'image/png',
    model: 'flowstage-local-plate-v1',
    sourceMode: 'local_studio',
    fallbackReason,
  };
}

export async function invokeVeoVideoOrNull(input: {
  prompt: string;
  aspectRatio: AspectRatio;
  durationSec: number;
  startFrame?: { bytes: Buffer; mimeType: string };
  endFrame?: { bytes: Buffer; mimeType: string };
}): Promise<{ bytes: Buffer; model: string; sourceMode: 'live_ai' } | null> {
  const mcpVideo = await invokeExternalMcpVideoOrNull({
    prompt: input.prompt,
    aspectRatio: input.aspectRatio,
    durationSec: input.durationSec,
    startFrame: input.startFrame,
  });
  if (mcpVideo) return mcpVideo;

  const profile = getSelectedProfile('shot_video');
  if (!hasLiveCredentials(profile)) return null;

  const key = resolveModelKey(profile);
  const baseUrl = resolveModelUrl(profile);

  const runVideoOnce = async (promptToUse: string, skipStartFrame = false) =>
    trackedModelCall('shot_video', profile, async () => {
      const ai = isVertexProvider(profile.provider)
        ? new GoogleGenAI({
            vertexai: true,
            project: profile.gcpProject || process.env.GOOGLE_CLOUD_PROJECT || '',
            location: profile.gcpLocation || process.env.GOOGLE_CLOUD_LOCATION || 'us-central1',
          })
        : new GoogleGenAI({ apiKey: key, ...(baseUrl ? { httpOptions: { baseUrl, timeout: 120000 } } : { httpOptions: { timeout: 120000 } }) });

      const useStartFrame = !skipStartFrame && input.startFrame ? input.startFrame : undefined;

      // Gemini Omni 1.1 / 1.2 Flash path via Interactions API (supported on Google AI Studio!)
      if (/omni/i.test(profile.model)) {
        const omniInput = useStartFrame
          ? [
              {
                type: 'image' as const,
                data: useStartFrame.bytes.toString('base64'),
                mime_type: useStartFrame.mimeType,
              },
              { type: 'text' as const, text: promptToUse },
            ]
          : promptToUse;
        const result = await withTimeout<any>(
          (ai as any).interactions.create({
            model: profile.model,
            input: omniInput,
            response_format: { type: 'video', aspect_ratio: input.aspectRatio, resolution: '720p' },
          }),
          120_000,
          'GEMINI_OMNI_VIDEO',
        );
        const outputBlock = Array.isArray(result?.outputs)
          ? result.outputs.find((o: any) => o?.type === 'video' && o?.data)
          : null;
        const encoded = result?.output_video?.data || outputBlock?.data;
        if ((result?.status && result.status !== 'completed') || !encoded) {
          throw Object.assign(new Error(`GEMINI_OMNI_NO_VIDEO:${result?.status || 'empty'}`), {
            code: 'GEMINI_OMNI_NO_VIDEO',
          });
        }
        return {
          bytes: Buffer.from(encoded, 'base64'),
          model: profile.model,
          sourceMode: 'live_ai' as const,
        };
      }

      let operation = await withTimeout<any>(
        (ai.models as any).generateVideos({
          model: profile.model,
          prompt: promptToUse,
          ...(useStartFrame
            ? {
                image: {
                  imageBytes: useStartFrame.bytes.toString('base64'),
                  mimeType: useStartFrame.mimeType,
                },
              }
            : {}),
          config: {
            aspectRatio: input.aspectRatio,
            numberOfVideos: 1,
            ...(input.endFrame && !skipStartFrame
              ? {
                  lastFrame: {
                    imageBytes: input.endFrame.bytes.toString('base64'),
                    mimeType: input.endFrame.mimeType,
                  },
                }
              : {}),
          },
        }),
        90_000,
        'VEO_SUBMIT',
      );

      const deadline = Date.now() + 180000;
      while (!operation.done && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 4500));
        operation = await (ai.operations as any).getVideosOperation({ operation });
      }
      if (!operation.done) throw new Error('VEO_OPERATION_TIMEOUT');

      const videoObj = operation.response?.generatedVideos?.[0]?.video;
      if (videoObj?.videoBytes) {
        return {
          bytes: Buffer.from(videoObj.videoBytes, 'base64'),
          model: profile.model,
          sourceMode: 'live_ai' as const,
        };
      }
      if (videoObj?.uri) {
        const dlUrl = new URL(videoObj.uri);
        const headers: Record<string, string> = {};
        if (!isVertexProvider(profile.provider) && key) headers['x-goog-api-key'] = key;
        if (isVertexProvider(profile.provider) && key) headers.Authorization = `Bearer ${key}`;
        const resp = await fetch(dlUrl, { headers, signal: AbortSignal.timeout(60000) });
        if (!resp.ok) throw new Error(`VEO_DOWNLOAD_HTTP_${resp.status}`);
        return {
          bytes: Buffer.from(await resp.arrayBuffer()),
          model: profile.model,
          sourceMode: 'live_ai' as const,
        };
      }
      throw new Error('VEO_NO_VIDEO_OUTPUT');
    });

  try {
    return await runVideoOnce(input.prompt, false);
  } catch (err) {
    if (isSafetyBlockedError(err)) {
      try {
        console.warn('[VideoGen] Safety filter hit, retrying text-only with softened cinematic prompt...');
        return await runVideoOnce(sanitizePromptForSafety(input.prompt), true);
      } catch (retryErr) {
        console.warn('[VideoGen] Safety retry fallback to 2.5D camera motion:', retryErr instanceof Error ? retryErr.message.slice(0, 160) : '');
        return null;
      }
    }
    const msg = err instanceof Error ? err.message : String(err || '');
    if (/TIMEOUT|503|504|UNAVAILABLE|overloaded|ECONNRESET|fetch failed/i.test(msg)) {
      try {
        console.warn('[VideoGen] Transient timeout/503, retrying once after 2s:', msg.slice(0, 140));
        await new Promise((r) => setTimeout(r, 2000));
        return await runVideoOnce(input.prompt, false);
      } catch (retryErr) {
        console.warn(
          '[VideoGen] Retry still timed out/failed, falling back to 2.5D camera motion:',
          retryErr instanceof Error ? retryErr.message.slice(0, 160) : '',
        );
        return null;
      }
    }
    if (/\b(429|403|404)\b|RESOURCE_EXHAUSTED|quota|limit:\s*0|billing|NOT_FOUND|PERMISSION_DENIED|only supported by the Gemini Enterprise/i.test(msg)) {
      console.warn('[VideoGen] Quota/endpoint fallback to 2.5D camera motion:', msg.slice(0, 200));
      return null;
    }
    throw err;
  }
}

export async function invokeTtsOrNull(input: {
  text: string;
  voiceId: string;
  styleHint?: string;
}): Promise<{ bytes: Buffer; durationSec: number; srt: string; model: string; sourceMode: 'live_ai' } | null> {
  const mcpTts = await invokeExternalMcpTtsOrNull(input);
  if (mcpTts) {
    const work = await mkdtemp(path.join(os.tmpdir(), 'flowstage-mcp-tts-'));
    try {
      const ext = mcpTts.mimeType.includes('wav') ? 'wav' : 'mp3';
      const src = path.join(work, `speech.${ext}`);
      const mp3File = path.join(work, 'speech.mp3');
      await writeFile(src, mcpTts.bytes);
      if (ext !== 'mp3') {
        await execFileAsync(
          FFMPEG_BIN,
          ['-hide_banner', '-loglevel', 'error', '-nostdin', '-i', src, '-c:a', 'libmp3lame', '-b:a', '160k', '-y', mp3File],
          { timeout: 30000 },
        );
      }
      const durationSec = await probeMediaDuration(mp3File);
      const bytes = await readFile(mp3File);
      const srt = buildSrtFromSentences(input.text, durationSec);
      return { bytes, durationSec, srt, model: mcpTts.model, sourceMode: 'live_ai' };
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  }

  const profile = getSelectedProfile('voice_narration');
  if (!hasLiveCredentials(profile)) return null;

  const key = resolveModelKey(profile);
  const baseUrl = resolveModelUrl(profile);

  try {
    return await trackedModelCall('voice_narration', profile, async () => {
      const work = await mkdtemp(path.join(os.tmpdir(), 'flowstage-tts-'));
      try {
        const mp3File = path.join(work, 'speech.mp3');

        if (profile.provider === 'openai_tts') {
          const endpoint = new URL(baseUrl.replace(/\/$/, '') + '/audio/speech');
          const resp = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(key ? { Authorization: `Bearer ${key}` } : {}),
            },
            signal: AbortSignal.timeout(90000),
            body: JSON.stringify({
              model: profile.model,
              input: input.text,
              voice: input.voiceId || 'alloy',
              response_format: 'mp3',
            }),
          });
          if (!resp.ok) throw Object.assign(new Error(`OPENAI_TTS_HTTP_${resp.status}`), { status: resp.status });
          await writeFile(mp3File, Buffer.from(await resp.arrayBuffer()));
        } else if (profile.provider === 'vertex_tts') {
          const resp = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${key}`,
              'Content-Type': 'application/json',
              ...(profile.gcpProject ? { 'X-Goog-User-Project': profile.gcpProject } : {}),
            },
            signal: AbortSignal.timeout(90000),
            body: JSON.stringify({
              input: { text: input.text },
              voice: {
                languageCode: profile.model.split('-').slice(0, 2).join('-') || 'cmn-CN',
                name: profile.model,
              },
              audioConfig: { audioEncoding: 'MP3' },
            }),
          });
          if (!resp.ok) throw Object.assign(new Error(`CHIRP_TTS_HTTP_${resp.status}`), { status: resp.status });
          const body = (await resp.json()) as any;
          if (!body?.audioContent) throw new Error('CHIRP_NO_AUDIO');
          await writeFile(mp3File, Buffer.from(body.audioContent, 'base64'));
        } else {
          // Gemini TTS (24kHz s16le PCM -> MP3 via FFmpeg) requires v1beta for speechConfig in @google/genai >= 2.0
          const ai = new GoogleGenAI({
            apiKey: key,
            httpOptions: { apiVersion: 'v1beta', ...(baseUrl ? { baseUrl } : {}) },
          });
          const voiceName = (input.voiceId || 'Aoede').replace(/^gemini:/i, '').split('-')[0] || 'Aoede';
          const cleanSpoken = (input.text || '').replace(/^【[^】]+】\s*/, '').trim();
          const styleLine = input.styleHint
            ? `情绪与演绎风格：${input.styleHint}。`
            : '情绪与演绎风格：沉稳克制、富有电影史诗感与真实呼吸感的标准普通话配音。';
          const ttsPrompt = `请作为专业影视配音演员，只朗读下方原文台词，绝对不要读出指令、角色名或添加任何解释。${styleLine}\n\n${cleanSpoken}`;
          const res = await ai.models.generateContent({
            model: profile.model,
            contents: ttsPrompt,
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
            },
          });
          const inline = res.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData?.data)?.inlineData;
          if (!inline?.data) throw new Error('GEMINI_TTS_NO_AUDIO');
          const pcmPath = path.join(work, 'raw.pcm');
          await writeFile(pcmPath, Buffer.from(inline.data, 'base64'));
          await execFileAsync(
            FFMPEG_BIN,
            ['-hide_banner', '-loglevel', 'error', '-nostdin', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', pcmPath, '-c:a', 'libmp3lame', '-b:a', '160k', '-y', mp3File],
            { timeout: 30000 },
          );
        }

        const durationSec = await probeMediaDuration(mp3File);
        const bytes = await readFile(mp3File);
        const srt = buildSrtFromSentences(input.text, durationSec);
        return {
          bytes,
          durationSec,
          srt,
          model: profile.model,
          sourceMode: 'live_ai' as const,
        };
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');
    if (/\b(429|403|404|503)\b|RESOURCE_EXHAUSTED|quota|limit:\s*0|billing|NOT_FOUND|PERMISSION_DENIED|UNAVAILABLE/i.test(msg)) {
      console.warn('[TTS] Quota/availability fallback to local guide cadence:', msg.slice(0, 180));
      return null;
    }
    throw err;
  }
}

export async function invokeMusicGeneration(input: {
  prompt: string;
  mood: MusicMoodId;
  durationSec: number;
  lengthMode?: 'clip' | 'full';
  preferProcedural?: boolean;
}): Promise<{
  bytes: Buffer;
  durationSec: number;
  lyrics?: string;
  model: string;
  sourceMode: 'live_ai' | 'local_studio';
}> {
  if (!input.preferProcedural) {
    const mcpMusic = await invokeExternalMcpMusicOrNull({
      prompt: input.prompt,
      durationSec: input.durationSec,
    });
    if (mcpMusic) {
      const work = await mkdtemp(path.join(os.tmpdir(), 'flowstage-mcp-music-'));
      try {
        const ext = mcpMusic.mimeType.includes('wav') ? 'wav' : 'mp3';
        const src = path.join(work, `score.${ext}`);
        const out = path.join(work, 'score.mp3');
        await writeFile(src, mcpMusic.bytes);
        if (ext !== 'mp3') {
          await execFileAsync(
            FFMPEG_BIN,
            ['-hide_banner', '-loglevel', 'error', '-nostdin', '-i', src, '-c:a', 'libmp3lame', '-b:a', '192k', '-y', out],
            { timeout: 30000 },
          );
        }
        const durationSec = await probeMediaDuration(out);
        return {
          bytes: await readFile(out),
          durationSec,
          model: mcpMusic.model,
          sourceMode: 'live_ai',
        };
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    }
  }

  const feature: ModelFeature = input.lengthMode === 'full' ? 'music_long' : 'music_score';
  const profile = getSelectedProfile(feature);

  if (!input.preferProcedural && hasLiveCredentials(profile)) {
    const key = resolveModelKey(profile);
    const baseUrl = resolveModelUrl(profile);

    if (isVertexProvider(profile.provider) && key) {
      return trackedModelCall(feature, profile, async () => {
        const project = profile.gcpProject || process.env.GOOGLE_CLOUD_PROJECT || '';
        const location = profile.gcpLocation || process.env.GOOGLE_CLOUD_LOCATION || 'us-central1';
        const url = `https://${location}-aiplatform.googleapis.com/v1/projects/${encodeURIComponent(project)}/locations/${encodeURIComponent(location)}/publishers/google/models/${encodeURIComponent(profile.model)}:predict`;
        const resp = await fetch(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(120000),
          body: JSON.stringify({
            instances: [{ prompt: input.prompt }],
            parameters: { sample_count: 1 },
          }),
        });
        if (!resp.ok) throw Object.assign(new Error(`LYRIA_HTTP_${resp.status}`), { status: resp.status });
        const body = (await resp.json()) as any;
        const b64 = body?.predictions?.[0]?.bytesBase64Encoded || body?.predictions?.[0]?.audioContent;
        if (!b64) throw new Error('LYRIA_NO_AUDIO_BYTES');
        const work = await mkdtemp(path.join(os.tmpdir(), 'flowstage-lyria-'));
        try {
          const src = path.join(work, 'lyria.wav');
          const out = path.join(work, 'lyria.mp3');
          await writeFile(src, Buffer.from(b64, 'base64'));
          await execFileAsync(
            FFMPEG_BIN,
            ['-hide_banner', '-loglevel', 'error', '-nostdin', '-i', src, '-c:a', 'libmp3lame', '-b:a', '192k', '-y', out],
            { timeout: 30000 },
          );
          const durationSec = await probeMediaDuration(out);
          return {
            bytes: await readFile(out),
            durationSec,
            model: profile.model,
            sourceMode: 'live_ai' as const,
          };
        } finally {
          await rm(work, { recursive: true, force: true });
        }
      });
    }

    // Scentora AI Studio Lyria 3 Clip (lyria-3-clip-preview) & Lyria 3.5 (lyria-3.5) via interactions.create
    if (profile.provider === 'lyria_music' && key) {
      try {
        return await trackedModelCall(feature, profile, async () => {
          const ai = new GoogleGenAI({
            apiKey: key,
            httpOptions: {
              timeout: input.lengthMode === 'full' ? 300_000 : 120_000,
              ...(baseUrl ? { baseUrl } : {}),
            },
          });
          const response = await (ai as any).interactions.create({
            model: profile.model,
            input: input.prompt,
          });
          const encoded = response?.output_audio?.data;
          if (response?.status !== 'completed' || !encoded) {
            throw Object.assign(new Error('GEMINI_MUSIC_NO_AUDIO'), { code: 'GEMINI_MUSIC_NO_AUDIO' });
          }
          const bytes = Buffer.from(encoded, 'base64');
          const work = await mkdtemp(path.join(os.tmpdir(), 'flowstage-lyria3-'));
          try {
            const mp3Path = path.join(work, 'lyria.mp3');
            await writeFile(mp3Path, bytes);
            const durationSec = await probeMediaDuration(mp3Path);
            const lyrics = typeof response.output_text === 'string' ? response.output_text.trim().slice(0, 4000) : '';
            return {
              bytes,
              durationSec,
              lyrics: lyrics || undefined,
              model: profile.model,
              sourceMode: 'live_ai' as const,
            };
          } finally {
            await rm(work, { recursive: true, force: true });
          }
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err || '');
        if (/\b(429|403|404|503)\b|RESOURCE_EXHAUSTED|quota|limit:\s*0|billing|NOT_FOUND|PERMISSION_DENIED|UNAVAILABLE/i.test(msg)) {
          console.warn('[MusicGen] Quota/availability fallback to procedural score:', msg.slice(0, 180));
        } else {
          throw err;
        }
      }
    }
  }

  const bytes = await synthesizeProceduralScoreMp3(input.mood, input.durationSec);
  return {
    bytes,
    durationSec: Math.max(4, Math.round(input.durationSec)),
    model: `flowstage-procedural-${input.mood}`,
    sourceMode: 'local_studio',
  };
}
