import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const tempDir = mkdtempSync(path.join(os.tmpdir(), 'flowstage-http-test-'));
process.env.FLOWSTAGE_DATA_DIR = tempDir;
process.env.NODE_ENV = 'test';

describe('FlowStage Express HTTP API Routes', () => {
  let baseUrl = '';
  let server: any;

  beforeAll(async () => {
    const mod = await import('../server/index');
    await new Promise<void>((resolve) => {
      server = mod.app.listen(0, '127.0.0.1', () => {
        const port = (server.address() as AddressInfo).port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('serves model-config, creative-skills, mcp, and project mutation routes with HTTP 200', async () => {
    const health = await fetch(`${baseUrl}/api/health`);
    expect(health.status).toBe(200);

    const mc = await fetch(`${baseUrl}/api/model-config`);
    expect(mc.status).toBe(200);
    const mcJson = await mc.json();
    expect(mcJson.configuration.profiles.length).toBeGreaterThan(10);

    const sk = await fetch(`${baseUrl}/api/creative-skills`);
    expect(sk.status).toBe(200);

    const mcpInfo = await fetch(`${baseUrl}/api/mcp/info`);
    expect(mcpInfo.status).toBe(200);

    const mcpRpc = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    expect(mcpRpc.status).toBe(200);
    const rpcBody = await mcpRpc.json();
    expect(rpcBody.result.tools.length).toBe(11);

    const projectsRes = await fetch(`${baseUrl}/api/projects`);
    expect(projectsRes.status).toBe(200);
    const { items } = await projectsRes.json();
    const pid = items.find((p: any) => p.id === 'proj_quiet_frame')?.id || items[0].id;

    const ingRes = await fetch(`${baseUrl}/api/projects/${pid}/ingredients/ing_char_lin/image`, {
      method: 'POST',
    });
    expect(ingRes.status).toBe(200);
    const ingBody = await ingRes.json();
    expect(ingBody.artifactId).toMatch(/^media_/);

    const mediaRes = await fetch(`${baseUrl}/api/media/${ingBody.artifactId}`);
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get('content-type')).toBe('image/png');

    const kfRes = await fetch(`${baseUrl}/api/projects/${pid}/shots/0/keyframe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slot: 'start' }),
    });
    expect(kfRes.status).toBe(200);

    const contRes = await fetch(`${baseUrl}/api/projects/${pid}/continuity-review`, {
      method: 'POST',
    });
    expect(contRes.status).toBe(200);
    const contBody = await contRes.json();
    expect(contBody.report).toContain('第 1 镜');

    // Test external MCP client probe against FlowStage's own Streamable HTTP MCP endpoint
    const probeRes = await fetch(`${baseUrl}/api/mcp/probe-external`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: `${baseUrl}/api/mcp` }),
    });
    expect(probeRes.status).toBe(200);
    const probeBody = await probeRes.json();
    expect(probeBody.ok).toBe(true);
    expect(probeBody.serverName).toBe('flowstage-genmedia-mcp');
    expect(probeBody.tools.length).toBe(11);

    // Test Chrome extension ZIP bundle download & chrome-extension CORS header
    const zipRes = await fetch(`${baseUrl}/api/flow-bridge/extension.zip`, {
      headers: { Origin: 'chrome-extension://abcdefghijklmnop' },
    });
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers.get('content-type')).toBe('application/zip');
    expect(zipRes.headers.get('access-control-allow-origin')).toBe('chrome-extension://abcdefghijklmnop');
    const zipBytes = Buffer.from(await zipRes.arrayBuffer());
    expect(zipBytes.subarray(0, 4).toString('hex')).toBe('504b0304');
  });

  it('executes AI Director Auto-Pilot Agent end-to-end via MCP tools and produces a master MP4', async () => {
    const startRes = await fetch(`${baseUrl}/api/agent/autopilot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'AutoPilot 测试短片',
        premise: '清晨薄雾中的玻璃花房，一滴露珠落在薰衣草叶尖，光线缓缓铺满桌面。',
        aspectRatio: '16:9',
        targetDurationSec: 12,
        generateIngredients: true,
        generateShotMedia: false,
        generateAudio: true,
        composeMaster: true,
      }),
    });
    expect(startRes.status).toBe(200);
    const started = await startRes.json();
    expect(started.runId).toMatch(/^ap_/);

    let current = started;
    const deadline = Date.now() + 90_000;
    while (current.status === 'running' && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 500));
      const pollRes = await fetch(`${baseUrl}/api/agent/autopilot/${started.runId}`);
      expect(pollRes.status).toBe(200);
      current = await pollRes.json();
    }

    expect(current.status).toBe('done');
    expect(current.projectId).toBeTruthy();
    expect(current.masterArtifactId).toMatch(/^media_/);
    expect(current.googleFlowPackReady).toBe(true);

    const mp4Res = await fetch(`${baseUrl}/api/media/${current.masterArtifactId}`);
    expect(mp4Res.status).toBe(200);
    expect(mp4Res.headers.get('content-type')).toBe('video/mp4');
  }, 100_000);

  it('supports 60s Song Dynasty comic drama, 2.5D FX, multi-cast TTS, and Series next-episode inheritance', async () => {
    const ep1Res = await fetch(`${baseUrl}/api/projects/proj_song_ep1`);
    expect(ep1Res.status).toBe(200);
    const { project: ep1 } = await ep1Res.json();
    expect(ep1.targetDurationSec).toBe(60);
    expect(ep1.storyboard.length).toBe(10);
    expect(ep1.comicStyleMode).toBe(true);
    expect(ep1.audio.voiceMode).toBe('multi_cast');

    // Render Shot 7 (screen_shake + comic overlay)
    const takeRes = await fetch(`${baseUrl}/api/projects/proj_song_ep1/shots/6/take`, { method: 'POST' });
    expect(takeRes.status).toBe(200);
    const takeBody = await takeRes.json();
    expect(takeBody.take.artifactId).toMatch(/^media_/);

    // Synthesize 4-speaker multi-cast narration track
    const ttsRes = await fetch(`${baseUrl}/api/projects/proj_song_ep1/audio/narration`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoFitTimeline: false }),
    });
    expect(ttsRes.status).toBe(200);
    const ttsBody = await ttsRes.json();
    expect(ttsBody.project.audio.srtSubtitles).toContain('【林默】');
    expect(ttsBody.project.audio.srtSubtitles).toContain('【周铁山】');

    // Create Episode 2 inheriting Series Bible ingredients & Episode 1 recap
    const ep2Res = await fetch(`${baseUrl}/api/projects/proj_song_ep1/next-episode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(ep2Res.status).toBe(200);
    const ep2 = await ep2Res.json();
    expect(ep2.seriesId).toBe('series_iron_song');
    expect(ep2.episodeNumber).toBe(2);
    expect(ep2.screenplay.ingredients.length).toBe(4);
    expect(ep2.previousEpisodeRecap).toContain('第1集前情提要');
  }, 90_000);
});
