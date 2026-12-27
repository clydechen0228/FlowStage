import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const tempDataDir = mkdtempSync(path.join(os.tmpdir(), 'flowstage-test-data-'));
process.env.FLOWSTAGE_DATA_DIR = tempDataDir;
process.env.NODE_ENV = 'test';

describe('FlowStage Model Settings, 4-Stage Video Engine & MCP Integration', () => {
  afterAll(() => {
    rmSync(tempDataDir, { recursive: true, force: true });
  });

  it('manages AES-256-GCM online credentials, model bindings, and version conflicts safely', async () => {
    const modelSvc = await import('../server/modelService');
    const initial = modelSvc.readModelConfiguration();
    expect(initial.version).toBe(1);
    expect(initial.configuration.profiles.length).toBeGreaterThanOrEqual(12);
    expect(initial.configuration.bindings.writer_script).toBe('gemini-pro-studio');
    expect(initial.configuration.bindings.shot_video).toBe('scentora-gemini-omni');

    // Encrypt online credential and ensure plaintext never appears in metadata
    const savedCred = modelSvc.saveProfileCredential('deepseek-compat', {
      apiKey: 'sk-test-secret-key-9876',
      baseUrl: 'https://api.deepseek.com/v1',
    });
    expect(savedCred.keyConfigured).toBe(true);
    expect(savedCred.keyMask).toBe('****9876');
    expect(JSON.stringify(savedCred)).not.toContain('sk-test-secret-key-9876');

    const profile = initial.configuration.profiles.find((p) => p.id === 'deepseek-compat')!;
    expect(modelSvc.resolveModelKey(profile)).toBe('sk-test-secret-key-9876');
    expect(modelSvc.modelCredentialMeta(profile).keyMask).toBe('****9876');

    // Clear online credential
    modelSvc.clearProfileCredential('deepseek-compat');
    expect(modelSvc.resolveModelKey(profile)).toBe('');

    // Optimistic version locking
    const updatedCfg = {
      ...initial.configuration,
      bindings: { ...initial.configuration.bindings, writer_script: 'deepseek-compat' },
    };
    const v2 = modelSvc.saveModelConfiguration(1, updatedCfg);
    expect(v2.version).toBe(2);
    expect(() => modelSvc.saveModelConfiguration(1, updatedCfg)).toThrow('MODEL_VERSION_CONFLICT');
  });

  it('executes full 4-stage video production, FFmpeg H.264/AAC master render, segment cache reuse, and MCP tools', async () => {
    const orch = await import('../server/orchestrator');
    const dbMod = await import('../server/db');
    const mcp = await import('../server/mcpServer');

    const proj = orch.createNewProject({
      title: '光影测试短片',
      premise: '清晨阳光穿过松林薄雾，露珠滑落叶尖，展现安静而充满生机的自然节律。',
      aspectRatio: '16:9',
      targetDurationSec: 12,
      targetShotSec: 4,
    });

    // Stage 1: Screenwriter & Ingredient plate
    const s1 = await orch.runScreenwriterStage(proj.id);
    expect(s1.project.screenplay.ingredients.length).toBeGreaterThanOrEqual(2);
    const ingPlate = await orch.generateIngredientReferenceImage(proj.id, s1.project.screenplay.ingredients[0].id);
    expect(dbMod.readMediaBytes(ingPlate.artifactId)?.bytes.length).toBeGreaterThan(2000);

    // Stage 2: Director conception & storyboard
    await orch.runDirectorConceptionStage(proj.id);
    const s2 = await orch.runDirectorStoryboardStage(proj.id);
    expect(s2.project.storyboard.length).toBeGreaterThanOrEqual(3);

    // Keep test fast: trim to 2 shots (3s keyframe camera + 3s 24fps SVG motion)
    s2.project.storyboard = s2.project.storyboard.slice(0, 2).map((shot, idx) => ({
      ...shot,
      index: idx,
      durationSec: 3,
      productionRoute: idx === 0 ? 'keyframes_video' : 'motion_svg',
      transition: 'dissolve',
    }));
    orch.saveProject(s2.project);

    // Stage 4 (auto-runs Stage 3 takes, narration, score, and FFmpeg xfade + subtitle master render!)
    const composed1 = await orch.composeProjectMasterVideo(proj.id, { highQuality: false, autoPrepareMissing: true });
    expect(composed1.manifest.revision).toBe(1);
    expect(composed1.manifest.segmentsRendered).toBe(2);
    expect(composed1.manifest.transitionsApplied).toBe(1);
    const masterBytes = dbMod.readMediaBytes(composed1.manifest.outputArtifactId);
    expect(masterBytes?.bytes.length).toBeGreaterThan(10000);
    expect(Math.abs(composed1.manifest.durationSec - 6)).toBeLessThan(0.5);

    // Second render without modifying shots must hit SHA-256 segment cache for both shots!
    const composed2 = await orch.composeProjectMasterVideo(proj.id, { highQuality: false, autoPrepareMissing: false });
    expect(composed2.manifest.revision).toBe(2);
    expect(composed2.manifest.segmentsReused).toBe(2);
    expect(composed2.manifest.segmentsRendered).toBe(0);

    // MCP JSON-RPC verification
    const toolsResp = await mcp.handleMcpJsonRpc({ jsonrpc: '2.0', id: 10, method: 'tools/list' });
    expect(toolsResp.result.tools.length).toBe(11);

    const flowPackResp = await mcp.handleMcpJsonRpc({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'flowstage_export_google_flow_pack', arguments: { projectId: proj.id } },
    });
    const parsedPack = JSON.parse(flowPackResp.result.content[0].text);
    expect(parsedPack.schema).toBe('flowstage.google-flow.scenebuilder.v1');
    expect(parsedPack.scenebuilderShots.length).toBe(2);
  }, 120000);
});
