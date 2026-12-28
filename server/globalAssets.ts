import { randomUUID } from 'node:crypto';
import type { AspectRatio, FlowIngredient, GlobalAssetRecord, StudioProject } from '../shared/studioTypes';
import { db, ensureMediaBytes, saveMediaArtifactAndSync } from './db';
import { cloudDeleteDoc, cloudReadCollection, cloudWriteDoc } from './cloudStore';
import { dimensionsForAspect } from './mediaRenderer';
import { invokeImageGeneration } from './providers';
import { getProject, listProjects, saveProject } from './orchestrator';

db.exec(`
  CREATE TABLE IF NOT EXISTS global_assets (
    id TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

function normKey(s: string): string {
  return (s || '').replace(/\([^)]*\)|（[^）]*）|\s+/g, '').toLowerCase();
}

export async function hydrateGlobalAssetsFromCloud(): Promise<void> {
  const docs = await cloudReadCollection('global_assets');
  if (!docs.length) return;
  const stmt = db.prepare(
    `INSERT INTO global_assets (id, payload, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
  );
  let count = 0;
  for (const { data } of docs) {
    if (typeof data.payload === 'string') {
      try {
        const asset = JSON.parse(data.payload) as GlobalAssetRecord;
        if (asset?.id && asset?.name) {
          stmt.run(asset.id, JSON.stringify(asset), asset.updatedAt || new Date().toISOString());
          count++;
        }
      } catch {
        // Ignore malformed doc
      }
    }
  }
  console.log(`[GlobalAssets] Hydrated ${count} global assets from R2/cloud.`);
}

export function listGlobalAssets(): GlobalAssetRecord[] {
  const rows = db.prepare('SELECT payload FROM global_assets ORDER BY updated_at DESC').all() as Array<{ payload: string }>;
  const out: GlobalAssetRecord[] = [];
  for (const row of rows) {
    try {
      out.push(JSON.parse(row.payload) as GlobalAssetRecord);
    } catch {
      // ignore
    }
  }
  return out;
}

export function getGlobalAsset(id: string): GlobalAssetRecord | null {
  const row = db.prepare('SELECT payload FROM global_assets WHERE id = ?').get(id) as { payload: string } | undefined;
  return row ? (JSON.parse(row.payload) as GlobalAssetRecord) : null;
}

export function saveGlobalAsset(asset: GlobalAssetRecord): GlobalAssetRecord {
  const now = new Date().toISOString();
  const next: GlobalAssetRecord = {
    ...asset,
    id: asset.id || `gasset_${randomUUID().slice(0, 10)}`,
    variantLabel: (asset.variantLabel || '基础定妆').trim(),
    createdAt: asset.createdAt || now,
    updatedAt: now,
  };
  db.prepare(
    `INSERT INTO global_assets (id, payload, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
  ).run(next.id, JSON.stringify(next), now);

  void cloudWriteDoc('global_assets', next.id, {
    id: next.id,
    payload: JSON.stringify(next),
    updatedAt: now,
  });

  // Sync updated portrait / voiceId / rules to any episode project referencing this globalAssetId
  syncGlobalAssetToLinkedProjects(next);
  return next;
}

export function deleteGlobalAsset(id: string): boolean {
  const res = db.prepare('DELETE FROM global_assets WHERE id = ?').run(id);
  void cloudDeleteDoc('global_assets', id);
  return Number(res.changes || 0) > 0;
}

function syncGlobalAssetToLinkedProjects(asset: GlobalAssetRecord): void {
  try {
    const summaries = listProjects();
    for (const item of summaries) {
      const proj = getProject(item.id);
      if (!proj) continue;
      let changed = false;
      for (let i = 0; i < proj.screenplay.ingredients.length; i++) {
        const ing = proj.screenplay.ingredients[i];
        if (ing.globalAssetId === asset.id) {
          proj.screenplay.ingredients[i] = {
            ...ing,
            kind: asset.kind,
            name: asset.variantLabel && asset.variantLabel !== '基础定妆' ? `${asset.name} (${asset.variantLabel})` : asset.name,
            variantLabel: asset.variantLabel,
            voiceId: asset.voiceId,
            summary: asset.summary,
            visualPrompt: asset.visualPrompt,
            continuityRules: asset.continuityRules,
            artifactId: asset.artifactId || ing.artifactId,
          };
          changed = true;
        }
      }
      if (asset.kind === 'character' && asset.voiceId && proj.screenplay.ingredients.some((i) => i.globalAssetId === asset.id)) {
        proj.audio.voiceCast = { ...(proj.audio.voiceCast || {}), [asset.name]: asset.voiceId };
        changed = true;
      }
      if (changed) {
        saveProject(proj);
      }
    }
  } catch (err) {
    console.warn('[GlobalAssets] Sync to linked projects skipped:', err instanceof Error ? err.message : String(err));
  }
}

export function createStoryVariantAsset(
  parentId: string,
  input: {
    variantLabel?: string;
    summary?: string;
    visualPrompt?: string;
    continuityRules?: string;
    sourceEpisode?: string;
  },
): GlobalAssetRecord {
  const parent = getGlobalAsset(parentId);
  if (!parent) throw new Error('PARENT_GLOBAL_ASSET_NOT_FOUND');
  const now = new Date().toISOString();
  const variantLabel = (input.variantLabel || '剧情演变版').trim();
  const created: GlobalAssetRecord = {
    id: `gasset_${randomUUID().slice(0, 10)}`,
    seriesId: parent.seriesId,
    seriesTitle: parent.seriesTitle,
    kind: parent.kind,
    name: parent.name,
    variantLabel,
    parentAssetId: parent.parentAssetId || parent.id,
    voiceId: parent.voiceId,
    summary: (input.summary || `${parent.summary}（${variantLabel}）`).trim(),
    visualPrompt: (input.visualPrompt || parent.visualPrompt).trim(),
    continuityRules: (input.continuityRules || `${parent.continuityRules}；本版本状态：${variantLabel}`).trim(),
    artifactId: undefined,
    sourceEpisode: input.sourceEpisode || variantLabel,
    createdAt: now,
    updatedAt: now,
  };
  return saveGlobalAsset(created);
}

export async function generateGlobalAssetPortrait(
  assetId: string,
  aspectRatio: AspectRatio = '16:9',
): Promise<{ asset: GlobalAssetRecord; artifactId: string; sourceMode: 'live_ai' | 'local_studio'; model: string }> {
  const asset = getGlobalAsset(assetId);
  if (!asset) throw new Error('GLOBAL_ASSET_NOT_FOUND');

  // If this is a story-state variant of a base asset, pass the base asset's locked R2 portrait as Reference Image #1
  // so the character's face/identity stays 100% locked across costume changes, injuries, or upgrades!
  const refImages: Array<{ bytes: Buffer; mimeType: string }> = [];
  let identityLockNote = '';
  if (asset.parentAssetId) {
    const parent = getGlobalAsset(asset.parentAssetId);
    if (parent?.artifactId) {
      const parentMedia = await ensureMediaBytes(parent.artifactId);
      if (parentMedia && parentMedia.record.sourceMode !== 'local_studio') {
        refImages.push({ bytes: parentMedia.bytes, mimeType: parentMedia.record.mimeType });
        identityLockNote = `STRICT IDENTITY LOCK TO REFERENCE IMAGE #1: Keep the EXACT SAME person's face, bone structure, eyes, age, and identity from Reference Image #1 (${parent.name}), updating ONLY the story-state costume, injury, props, or mood described below (${asset.variantLabel}). `;
      }
    }
  }

  const isChineseCharacter =
    asset.kind === 'character' &&
    /[\u4e00-\u9fff]/.test(`${asset.seriesTitle || ''} ${asset.name} ${asset.summary}`) &&
    !/east asian|chinese|asian|japanese|korean|caucasian|european|african/i.test(asset.visualPrompt);
  const ethnicityAnchor = isChineseCharacter
    ? 'Authentic East Asian Chinese person, natural Chinese facial features, black hair, '
    : '';

  const prompt = `${identityLockNote}Google Flow Global Reference Asset Sheet (${asset.kind} · ${asset.variantLabel}): ${ethnicityAnchor}${asset.visualPrompt}. Continuity anchor: ${asset.continuityRules}. Full-bleed cinematic photography, neutral clean composition, no text, no labels, no watermark.`;

  const result = await invokeImageGeneration({
    prompt,
    aspectRatio,
    referenceImages: refImages,
    fallbackMeta: {
      kind: asset.kind,
      title: `${asset.name} · ${asset.variantLabel}`,
      subtitle: `${asset.summary} | ${asset.continuityRules}`,
      seedIndex: Math.abs(asset.id.charCodeAt(7) || 1),
    },
  });

  const dims = dimensionsForAspect(aspectRatio);
  const artifact = await saveMediaArtifactAndSync({
    projectId: asset.seriesId || 'global_vault',
    kind: 'image',
    title: `全局资产定妆 · ${asset.name} (${asset.variantLabel})`,
    mimeType: result.mimeType,
    bytes: result.bytes,
    width: dims.width,
    height: dims.height,
    sourceMode: result.sourceMode,
    model: result.model,
    metadata: { globalAssetId: asset.id, kind: asset.kind, variantLabel: asset.variantLabel },
  });

  const saved = saveGlobalAsset({ ...asset, artifactId: artifact.id });
  return {
    asset: saved,
    artifactId: artifact.id,
    sourceMode: result.sourceMode,
    model: result.model,
  };
}

export function importProjectIngredientsToVault(projectId: string): {
  assets: GlobalAssetRecord[];
  importedCount: number;
  updatedCount: number;
  project: StudioProject;
} {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');

  const existing = listGlobalAssets();
  const seriesId = project.seriesId || `series_${project.id.slice(0, 12)}`;
  const seriesTitle = project.seriesTitle || project.title.replace(/·\s*第\d+集.*$/, '').trim();
  const epTag = `第${project.episodeNumber || 1}集`;
  let importedCount = 0;
  let updatedCount = 0;

  for (let i = 0; i < project.screenplay.ingredients.length; i++) {
    const ing = project.screenplay.ingredients[i];
    const baseName = ing.name.replace(/\s*[（(][^）)]*[）)]\s*$/, '').trim() || ing.name;
    const variantLabel = ing.variantLabel || '基础定妆';
    const voiceId = ing.voiceId || (ing.kind === 'character' ? project.audio.voiceCast?.[ing.name] || project.audio.voiceCast?.[baseName] : undefined);

    const found = existing.find(
      (a) =>
        (ing.globalAssetId && a.id === ing.globalAssetId) ||
        (a.kind === ing.kind && normKey(a.name) === normKey(baseName) && a.variantLabel === variantLabel),
    );

    if (found) {
      const merged = saveGlobalAsset({
        ...found,
        seriesId: found.seriesId || seriesId,
        seriesTitle: found.seriesTitle || seriesTitle,
        voiceId: found.voiceId || voiceId,
        artifactId: found.artifactId || ing.artifactId,
        summary: ing.summary || found.summary,
        visualPrompt: ing.visualPrompt || found.visualPrompt,
        continuityRules: ing.continuityRules || found.continuityRules,
      });
      project.screenplay.ingredients[i] = {
        ...ing,
        globalAssetId: merged.id,
        variantLabel: merged.variantLabel,
        voiceId: merged.voiceId,
        artifactId: merged.artifactId || ing.artifactId,
      };
      updatedCount++;
    } else {
      const created = saveGlobalAsset({
        id: `gasset_${randomUUID().slice(0, 10)}`,
        seriesId,
        seriesTitle,
        kind: ing.kind,
        name: baseName,
        variantLabel,
        voiceId,
        summary: ing.summary,
        visualPrompt: ing.visualPrompt,
        continuityRules: ing.continuityRules,
        artifactId: ing.artifactId,
        sourceEpisode: epTag,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      existing.push(created);
      project.screenplay.ingredients[i] = {
        ...ing,
        globalAssetId: created.id,
        variantLabel: created.variantLabel,
        voiceId: created.voiceId,
      };
      importedCount++;
    }
  }

  const savedProject = saveProject(project);
  return {
    assets: listGlobalAssets(),
    importedCount,
    updatedCount,
    project: savedProject,
  };
}

export function bindGlobalAssetToProject(projectId: string, assetId: string): StudioProject {
  const project = getProject(projectId);
  if (!project) throw new Error('PROJECT_NOT_FOUND');
  const asset = getGlobalAsset(assetId);
  if (!asset) throw new Error('GLOBAL_ASSET_NOT_FOUND');

  const displayName =
    asset.variantLabel && asset.variantLabel !== '基础定妆' ? `${asset.name} (${asset.variantLabel})` : asset.name;

  const existingIdx = project.screenplay.ingredients.findIndex((i) => i.globalAssetId === asset.id);
  const nextIng: FlowIngredient = {
    id: existingIdx >= 0 ? project.screenplay.ingredients[existingIdx].id : `ing_${randomUUID().slice(0, 8)}`,
    globalAssetId: asset.id,
    variantLabel: asset.variantLabel,
    voiceId: asset.voiceId,
    kind: asset.kind,
    name: displayName,
    summary: asset.summary,
    visualPrompt: asset.visualPrompt,
    continuityRules: asset.continuityRules,
    artifactId: asset.artifactId,
  };

  if (existingIdx >= 0) {
    project.screenplay.ingredients[existingIdx] = nextIng;
  } else {
    project.screenplay.ingredients.push(nextIng);
  }

  if (asset.kind === 'character' && asset.voiceId) {
    project.audio.voiceCast = {
      ...(project.audio.voiceCast || {}),
      [asset.name]: asset.voiceId,
      [displayName]: asset.voiceId,
    };
  }

  return saveProject(project);
}
