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
    const pid = items[0].id;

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
  });
});
