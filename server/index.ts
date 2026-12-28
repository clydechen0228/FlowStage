import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { db, ensureMediaBytes, hydrateMediaMetadataFromCloud, listProjectArtifacts, saveMediaArtifactAndSync } from './db';
import { isCloudPersistenceActive } from './cloudStore';
import { isR2PersistenceActive } from './r2Store';
import { buildZipBuffer } from './zipBuilder';
import {
  checkProfileConnection,
  clearProfileCredential,
  connectionHash,
  discoverProfileModels,
  getConfigurationHistory,
  getModelStatistics,
  hydrateModelsAndSkillsFromCloud,
  modelCredentialMeta,
  readCreativeSkills,
  readModelConfiguration,
  saveCreativeSkills,
  saveModelConfiguration,
  saveProfileCredential,
  seedEnvCredentials,
} from './modelService';
import {
  buildGoogleFlowScenebuilderPackage,
  composeProjectMasterVideo,
  createNewProject,
  createNextEpisodeInSeries,
  ensureSeedProject,
  generateAllIngredientArtifacts,
  generateIngredientReferenceImage,
  generateProjectNarration,
  generateProjectScore,
  generateSeasonArcAndMemory,
  generateShotKeyframe,
  generateShotVideoTake,
  getBatchStatus,
  getProject,
  hydrateProjectsFromCloud,
  listProjects,
  restoreStoryboardFromRun,
  runContinuityReview,
  runDirectorConceptionStage,
  runDirectorStoryboardStage,
  runScreenwriterStage,
  saveProject,
  startBatchProduction,
} from './orchestrator';
import { MCP_SERVER_INFO, MCP_TOOLS, handleMcpJsonRpc } from './mcpServer';
import { getExternalMcpUrl, probeExternalMcp, type ExternalMcpSlot } from './mcpClient';
import {
  bindGlobalAssetToProject,
  createStoryVariantAsset,
  deleteGlobalAsset,
  generateGlobalAssetPortrait,
  hydrateGlobalAssetsFromCloud,
  importProjectIngredientsToVault,
  listGlobalAssets,
  saveGlobalAsset,
} from './globalAssets';
import { getAutoPilotRun, listAutoPilotRuns, startAutoPilotRun } from './agentDirector';

export const app = express();
app.use(express.json({ limit: '35mb' }));
app.use((req, res, next) => {
  const origin = String(req.headers.origin || '');
  if (origin.startsWith('chrome-extension://')) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  if (req.url.startsWith('/api/')) {
    console.log(`[API] ${req.method} ${req.url}`);
  }
  return next();
});

// Health & capabilities
app.get('/api/health', (_req, res) => {
  const { version, configuration } = readModelConfiguration();
  res.json({
    ok: true,
    studio: 'FlowStage',
    cloudPersistence: isCloudPersistenceActive(),
    r2MediaPersistence: isR2PersistenceActive(),
    modelConfigVersion: version,
    profileCount: configuration.profiles.length,
    mcp: MCP_SERVER_INFO,
  });
});

// ============================================================================
// MODEL CONFIGURATION & ONLINE ENCRYPTED CREDENTIALS ROUTES (Scentora-derived)
// ============================================================================
app.get('/api/model-config', (_req, res) => {
  try {
    const c = readModelConfiguration();
    const checks = db.prepare('SELECT * FROM model_connection_checks').all() as any[];
    const availability = Object.fromEntries(
      c.configuration.profiles.map((p) => {
        const meta = modelCredentialMeta(p);
        const hash = connectionHash(p, meta.credentialDigest);
        const checkRow = checks.find((x) => x.profile_id === p.id && x.profile_hash === hash);
        return [
          p.id,
          {
            ...meta,
            check: checkRow
              ? { ok: Boolean(checkRow.ok), detail: String(checkRow.detail), checked_at: String(checkRow.checked_at) }
              : null,
          },
        ];
      }),
    );
    res.json({ ...c, availability });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'MODEL_CONFIG_READ_FAILED' });
  }
});

app.put('/api/model-config', (req, res) => {
  try {
    const updated = saveModelConfiguration(Number(req.body?.expectedVersion), req.body?.configuration);
    res.json(updated);
  } catch (err) {
    const code = err instanceof Error ? err.message : 'MODEL_CONFIG_SAVE_FAILED';
    const status = code === 'MODEL_VERSION_CONFLICT' ? 409 : 400;
    res.status(status).json({ error: code });
  }
});

app.post('/api/model-config/import-env', (_req, res) => {
  try {
    const c = readModelConfiguration();
    res.json(seedEnvCredentials(c.configuration.profiles));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'IMPORT_ENV_FAILED' });
  }
});

app.put('/api/model-config/:id/credentials', (req, res) => {
  try {
    const c = readModelConfiguration();
    const p = c.configuration.profiles.find((x) => x.id === req.params.id);
    if (!p) return res.status(404).json({ error: 'MODEL_PROFILE_NOT_FOUND' });
    const out = saveProfileCredential(p.id, {
      apiKey: typeof req.body?.apiKey === 'string' ? req.body.apiKey : undefined,
      clearKey: req.body?.clearKey === true,
      baseUrl: typeof req.body?.baseUrl === 'string' ? req.body.baseUrl : undefined,
      syncAllAiStudio: req.body?.syncAllAiStudio === true,
    });
    return res.json(out);
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'CREDENTIAL_SAVE_FAILED' });
  }
});

app.delete('/api/model-config/:id/credentials', (req, res) => {
  try {
    res.json(clearProfileCredential(req.params.id));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'CREDENTIAL_CLEAR_FAILED' });
  }
});

app.post('/api/model-config/:id/check', async (req, res) => {
  try {
    const result = await checkProfileConnection(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'CONNECTION_CHECK_FAILED' });
  }
});

app.post('/api/model-config/:id/discover-models', async (req, res) => {
  try {
    const result = await discoverProfileModels(req.params.id, {
      baseUrl: typeof req.body?.baseUrl === 'string' ? req.body.baseUrl : undefined,
      apiKey: typeof req.body?.apiKey === 'string' ? req.body.apiKey : undefined,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'MODEL_DISCOVERY_FAILED' });
  }
});

app.get('/api/model-config/statistics', (req, res) => {
  try {
    const days = Number(req.query.days || 7);
    const feature = req.query.feature ? String(req.query.feature) : undefined;
    res.json(getModelStatistics(days, feature));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'INVALID_STATS_FILTER' });
  }
});

app.get('/api/model-config/history', (_req, res) => {
  res.json({ items: getConfigurationHistory() });
});

// ============================================================================
// CREATIVE SKILLS ROUTES
// ============================================================================
app.get('/api/creative-skills', (_req, res) => {
  res.json(readCreativeSkills());
});

app.put('/api/creative-skills', (req, res) => {
  try {
    res.json(saveCreativeSkills(Number(req.body?.expectedVersion), req.body?.configuration));
  } catch (err) {
    const code = err instanceof Error ? err.message : 'CREATIVE_SKILLS_SAVE_FAILED';
    res.status(code === 'CREATIVE_SKILL_CONFLICT' ? 409 : 400).json({ error: code });
  }
});

// ============================================================================
// STUDIO PROJECTS & 4-STAGE VIDEO ORCHESTRATION ROUTES
// ============================================================================
app.get('/api/projects', (_req, res) => {
  res.json({ items: listProjects() });
});

app.post('/api/projects', (req, res) => {
  try {
    res.json(createNewProject(req.body || {}));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'CREATE_PROJECT_FAILED' });
  }
});

app.post('/api/projects/:id/next-episode', async (req, res) => {
  try {
    const created = await createNextEpisodeInSeries(req.params.id, req.body || {});
    res.json(created);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'NEXT_EPISODE_FAILED' });
  }
});

app.post('/api/projects/:id/series/generate-arc', async (req, res) => {
  try {
    const totalEpisodes = Math.max(3, Math.min(12, Number(req.body?.totalEpisodes) || 6));
    const out = await generateSeasonArcAndMemory(req.params.id, totalEpisodes);
    res.json({ ...out, artifacts: listProjectArtifacts(req.params.id) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'SEASON_ARC_FAILED' });
  }
});

app.post('/api/projects/:id/ingredients/generate-all', async (req, res) => {
  try {
    const out = await generateAllIngredientArtifacts(req.params.id);
    res.json({ ...out, artifacts: listProjectArtifacts(req.params.id) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'INGREDIENTS_BATCH_FAILED' });
  }
});

app.get('/api/projects/:id', (req, res) => {
  const project = getProject(req.params.id);
  if (!project) return res.status(404).json({ error: 'PROJECT_NOT_FOUND' });
  return res.json({
    project,
    artifacts: listProjectArtifacts(project.id),
    batch: getBatchStatus(project.id),
  });
});

app.put('/api/projects/:id', (req, res) => {
  try {
    const existing = getProject(req.params.id);
    if (!existing) return res.status(404).json({ error: 'PROJECT_NOT_FOUND' });
    const incoming = req.body?.project as any;
    if (!incoming || incoming.id !== existing.id) {
      return res.status(400).json({ error: 'INVALID_PROJECT_PAYLOAD' });
    }
    const saved = saveProject(incoming);
    return res.json({ project: saved, artifacts: listProjectArtifacts(saved.id) });
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'PROJECT_SAVE_FAILED' });
  }
});

// Stage 1: Screenwriter & Ingredients
app.post('/api/projects/:id/screenwriter', async (req, res) => {
  try {
    const out = await runScreenwriterStage(req.params.id);
    res.json({ ...out, artifacts: listProjectArtifacts(req.params.id) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'SCREENWRITER_FAILED' });
  }
});

app.post('/api/projects/:id/ingredients/:ingredientId/image', async (req, res) => {
  try {
    const out = await generateIngredientReferenceImage(req.params.id, req.params.ingredientId);
    res.json({ ...out, artifacts: listProjectArtifacts(req.params.id) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'INGREDIENT_IMAGE_FAILED' });
  }
});

// Stage 2: Director Conception & Storyboard
app.post('/api/projects/:id/director/conception', async (req, res) => {
  try {
    const out = await runDirectorConceptionStage(req.params.id);
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'DIRECTOR_CONCEPTION_FAILED' });
  }
});

app.post('/api/projects/:id/director/storyboard', async (req, res) => {
  try {
    const out = await runDirectorStoryboardStage(req.params.id);
    res.json({ ...out, artifacts: listProjectArtifacts(req.params.id) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'DIRECTOR_STORYBOARD_FAILED' });
  }
});

// Stage 3: Shot Keyframes, Takes, Upload, Batch, Continuity, Audio & Google Flow Export
app.post('/api/projects/:id/shots/:index/keyframe', async (req, res) => {
  try {
    const slot = req.body?.slot === 'end' ? 'end' : 'start';
    const out = await generateShotKeyframe(req.params.id, Number(req.params.index), slot);
    res.json({ ...out, artifacts: listProjectArtifacts(req.params.id) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'KEYFRAME_GENERATION_FAILED' });
  }
});

app.post('/api/projects/:id/shots/:index/take', async (req, res) => {
  try {
    const out = await generateShotVideoTake(req.params.id, Number(req.params.index));
    res.json({ ...out, artifacts: listProjectArtifacts(req.params.id) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'SHOT_TAKE_FAILED' });
  }
});

app.post('/api/projects/:id/shots/:index/upload', async (req, res) => {
  try {
    const project = getProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'PROJECT_NOT_FOUND' });
    const idx = Number(req.params.index);
    const shot = project.storyboard[idx];
    if (!shot) return res.status(404).json({ error: 'SHOT_NOT_FOUND' });

    const { dataBase64, mimeType, filename } = req.body || {};
    if (typeof dataBase64 !== 'string' || !['video/mp4', 'image/png', 'image/jpeg'].includes(mimeType)) {
      return res.status(400).json({ error: 'UNSUPPORTED_MEDIA_UPLOAD' });
    }
    const bytes = Buffer.from(dataBase64, 'base64');
    if (!bytes.length || bytes.length > 28 * 1024 * 1024) {
      return res.status(400).json({ error: 'UPLOAD_SIZE_INVALID' });
    }

    const isVideo = mimeType === 'video/mp4';
    const artifact = await saveMediaArtifactAndSync({
      projectId: project.id,
      kind: isVideo ? 'video' : 'image',
      title: `外部导入素材 (Google Flow) · 第 ${idx + 1} 镜 · ${String(filename || 'clip').slice(0, 40)}`,
      mimeType,
      bytes,
      sourceMode: 'uploaded',
      model: 'external-upload',
      metadata: { shotIndex: idx, filename },
    });

    if (isVideo) {
      const take = {
        id: `take_up_${Date.now().toString(36)}`,
        artifactId: artifact.id,
        kind: 'video' as const,
        route: shot.productionRoute,
        model: 'Google Flow / Uploaded MP4',
        sourceMode: 'uploaded' as const,
        durationSec: shot.durationSec,
        createdAt: artifact.createdAt,
      };
      shot.takes = [take, ...shot.takes];
      shot.activeTakeArtifactId = artifact.id;
    } else {
      shot.startFrameArtifactId = artifact.id;
    }

    const saved = saveProject(project);
    return res.json({ project: saved, artifactId: artifact.id, artifacts: listProjectArtifacts(project.id) });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'UPLOAD_FAILED' });
  }
});

app.post('/api/projects/:id/batch', async (req, res) => {
  try {
    const job = await startBatchProduction(
      req.params.id,
      Array.isArray(req.body?.shotIndices) ? req.body.shotIndices : undefined,
      req.body?.generateKeyframesFirst !== false,
    );
    res.json(job);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'BATCH_START_FAILED' });
  }
});

app.get('/api/projects/:id/batch', (req, res) => {
  res.json({ batch: getBatchStatus(req.params.id) });
});

app.post('/api/projects/:id/continuity-review', async (req, res) => {
  try {
    res.json(await runContinuityReview(req.params.id));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'CONTINUITY_REVIEW_FAILED' });
  }
});

app.post('/api/projects/:id/audio/narration', async (req, res) => {
  try {
    const out = await generateProjectNarration(req.params.id, Boolean(req.body?.autoFitTimeline));
    res.json({ ...out, artifacts: listProjectArtifacts(req.params.id) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'NARRATION_FAILED' });
  }
});

app.post('/api/projects/:id/audio/score', async (req, res) => {
  try {
    const out = await generateProjectScore(req.params.id);
    res.json({ ...out, artifacts: listProjectArtifacts(req.params.id) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'SCORE_FAILED' });
  }
});

app.post('/api/projects/:id/audio/score/upload', async (req, res) => {
  try {
    const project = getProject(req.params.id);
    if (!project) return res.status(404).json({ error: 'PROJECT_NOT_FOUND' });
    const { dataBase64, mimeType, filename } = req.body || {};
    const validMime = ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/m4a'];
    if (typeof dataBase64 !== 'string' || !validMime.includes(String(mimeType || ''))) {
      return res.status(400).json({ error: 'UNSUPPORTED_AUDIO_UPLOAD' });
    }
    const bytes = Buffer.from(dataBase64, 'base64');
    if (!bytes.length || bytes.length > 25 * 1024 * 1024) {
      return res.status(400).json({ error: 'AUDIO_SIZE_INVALID' });
    }
    const artifact = await saveMediaArtifactAndSync({
      projectId: project.id,
      kind: 'audio',
      title: `自定义配乐 · ${String(filename || 'score.mp3').slice(0, 48)}`,
      mimeType: mimeType === 'audio/mp3' ? 'audio/mpeg' : mimeType,
      bytes,
      sourceMode: 'uploaded',
      model: `自定义上传 (${String(filename || 'audio').slice(0, 32)})`,
    });
    project.audio.musicArtifactId = artifact.id;
    project.audio.musicSourceMode = 'uploaded';
    project.audio.musicModel = `自定义配乐 · ${String(filename || 'score').slice(0, 32)}`;
    project.audio.measuredMusicSec = project.targetDurationSec;
    const saved = saveProject(project);
    return res.json({ project: saved, artifactId: artifact.id, artifacts: listProjectArtifacts(project.id) });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'AUDIO_UPLOAD_FAILED' });
  }
});

app.get('/api/projects/:id/google-flow-pack', (req, res) => {
  try {
    const pack = buildGoogleFlowScenebuilderPackage(req.params.id);
    res.json(pack);
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'FLOW_PACK_FAILED' });
  }
});

app.get('/api/flow-bridge/extension.zip', (req, res) => {
  try {
    const extDir = path.resolve(process.cwd(), 'chrome-extension');
    const files = ['manifest.json', 'content.js', 'popup.html', 'popup.css', 'popup.js', 'README.md'];
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const liveOrigin = hostHeader ? `${proto}://${hostHeader}` : 'https://flowstage-104099020909.us-west1.run.app';

    const entries = files
      .filter((name) => existsSync(path.join(extDir, name)))
      .map((name) => {
        let data = readFileSync(path.join(extDir, name));
        if (name === 'popup.js') {
          const patched = data
            .toString('utf8')
            .replace(
              /const DEFAULT_STUDIO_URL = '[^']+';/,
              `const DEFAULT_STUDIO_URL = '${liveOrigin.replace(/'/g, '')}';`,
            );
          data = Buffer.from(patched, 'utf8');
        }
        return { name: `flowstage-google-flow-bridge/${name}`, data };
      });

    if (!entries.length) {
      return res.status(404).json({ error: 'EXTENSION_FILES_NOT_FOUND' });
    }
    const zip = buildZipBuffer(entries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="flowstage-google-flow-bridge.zip"');
    res.setHeader('Content-Length', String(zip.length));
    return res.send(zip);
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'EXTENSION_ZIP_FAILED' });
  }
});

// Stage 4: Master Multi-Track FFmpeg Compositor & Version History
app.post('/api/projects/:id/compose', async (req, res) => {
  try {
    const out = await composeProjectMasterVideo(req.params.id, {
      highQuality: Boolean(req.body?.highQuality),
      autoPrepareMissing: req.body?.autoPrepareMissing !== false,
    });
    res.json({ ...out, artifacts: listProjectArtifacts(req.params.id) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'MASTER_COMPOSE_FAILED' });
  }
});

app.post('/api/projects/:id/runs/:runId/restore', (req, res) => {
  try {
    const project = restoreStoryboardFromRun(req.params.id, req.params.runId);
    res.json({ project });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'RUN_RESTORE_FAILED' });
  }
});

// Media binary streaming (supports HTTP Range requests for HTML5 <video> & <audio> scrubbing!)
app.get('/api/media/:id', async (req, res) => {
  const found = await ensureMediaBytes(req.params.id);
  if (!found) return res.status(404).json({ error: 'MEDIA_NOT_FOUND' });

  const { record, bytes } = found;
  const total = bytes.length;
  res.setHeader('Content-Type', record.mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  if (req.query.download === '1') {
    res.setHeader('Content-Disposition', `attachment; filename="${record.filename}"`);
  }

  const range = req.headers.range;
  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (match) {
      const start = Number(match[1]);
      const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
      if (start >= 0 && start <= end && end < total) {
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(end - start + 1));
        return res.end(bytes.subarray(start, end + 1));
      }
    }
  }

  res.setHeader('Content-Length', String(total));
  return res.end(bytes);
});

// ============================================================================
// BUILT-IN MCP SERVER ENDPOINTS (JSON-RPC 2.0 Streamable HTTP + Tool Manifest)
// ============================================================================
app.get('/api/mcp/info', (_req, res) => {
  res.json({ server: MCP_SERVER_INFO, tools: MCP_TOOLS });
});

app.post('/api/mcp', async (req, res) => {
  const response = await handleMcpJsonRpc(req.body || {});
  res.json(response);
});

app.post('/api/mcp/probe-external', async (req, res) => {
  try {
    const slot = typeof req.body?.slot === 'string' ? (req.body.slot as ExternalMcpSlot) : undefined;
    const rawUrl = typeof req.body?.url === 'string' && req.body.url.trim()
      ? req.body.url.trim()
      : slot
        ? getExternalMcpUrl(slot)
        : '';
    if (!rawUrl) return res.status(400).json({ error: 'MCP_URL_REQUIRED' });
    const result = await probeExternalMcp(rawUrl);
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'MCP_PROBE_FAILED' });
  }
});

// ============================================================================
// AI DIRECTOR AUTO-PILOT AGENT ROUTES (MCP Tool-Calling Orchestrator)
// ============================================================================
app.get('/api/agent/autopilot', (_req, res) => {
  res.json({ items: listAutoPilotRuns() });
});

app.post('/api/agent/autopilot', async (req, res) => {
  try {
    const run = await startAutoPilotRun(req.body || {});
    res.json(run);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'AUTOPILOT_START_FAILED' });
  }
});

app.get('/api/agent/autopilot/:runId', (req, res) => {
  const run = getAutoPilotRun(req.params.runId);
  if (!run) return res.status(404).json({ error: 'AUTOPILOT_RUN_NOT_FOUND' });
  return res.json(run);
});

// ============================================================================
// GLOBAL ASSET VAULT ROUTES (Cross-Episode Characters, Props, Locations & Story Variants)
// ============================================================================
app.get('/api/global-assets', (_req, res) => {
  res.json({ items: listGlobalAssets() });
});

app.post('/api/global-assets', (req, res) => {
  try {
    const saved = saveGlobalAsset(req.body || {});
    res.json({ asset: saved, items: listGlobalAssets() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'GLOBAL_ASSET_SAVE_FAILED' });
  }
});

app.put('/api/global-assets/:id', (req, res) => {
  try {
    const saved = saveGlobalAsset({ ...(req.body || {}), id: req.params.id });
    res.json({ asset: saved, items: listGlobalAssets() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'GLOBAL_ASSET_UPDATE_FAILED' });
  }
});

app.delete('/api/global-assets/:id', (req, res) => {
  deleteGlobalAsset(req.params.id);
  res.json({ ok: true, items: listGlobalAssets() });
});

app.post('/api/global-assets/:id/variant', (req, res) => {
  try {
    const created = createStoryVariantAsset(req.params.id, req.body || {});
    res.json({ asset: created, items: listGlobalAssets() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'GLOBAL_ASSET_VARIANT_FAILED' });
  }
});

app.post('/api/global-assets/:id/portrait', async (req, res) => {
  try {
    const aspectRatio = req.body?.aspectRatio === '9:16' ? '9:16' : '16:9';
    const out = await generateGlobalAssetPortrait(req.params.id, aspectRatio);
    res.json({ ...out, items: listGlobalAssets() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'GLOBAL_ASSET_PORTRAIT_FAILED' });
  }
});

app.post('/api/projects/:id/global-assets/import', (req, res) => {
  try {
    const out = importProjectIngredientsToVault(req.params.id);
    res.json({ ...out, artifacts: listProjectArtifacts(req.params.id) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'GLOBAL_ASSET_IMPORT_FAILED' });
  }
});

app.post('/api/projects/:id/global-assets/:assetId/bind', (req, res) => {
  try {
    const project = bindGlobalAssetToProject(req.params.id, req.params.assetId);
    res.json({ project, artifacts: listProjectArtifacts(req.params.id) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'GLOBAL_ASSET_BIND_FAILED' });
  }
});

// Serve built SPA in production
const distDir = path.resolve(process.cwd(), 'dist');
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    return res.sendFile(path.join(distDir, 'index.html'));
  });
}

const port = Number(process.env.PORT || 8080);
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

if (process.env.NODE_ENV !== 'test') {
  (async () => {
    await Promise.all([
      hydrateModelsAndSkillsFromCloud(),
      hydrateMediaMetadataFromCloud(),
      hydrateGlobalAssetsFromCloud(),
    ]);
    await hydrateProjectsFromCloud();
  })()
    .catch((err) => console.warn('[CloudStore] Startup hydrate skipped:', err instanceof Error ? err.message : String(err)))
    .finally(() => {
      ensureSeedProject();
      app.listen(port, host, () => {
        console.log(`FlowStage Studio Server listening at http://localhost:${port}`);
      });
    });
}
