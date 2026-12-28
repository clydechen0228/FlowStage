import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MediaArtifactRecord } from '../shared/studioTypes';
import { cloudListMediaMetadata, cloudReadMediaArtifact, cloudSaveMediaArtifact } from './cloudStore';
import { isR2PersistenceActive, r2ListMediaMetadata, r2ReadMediaArtifact, r2SaveMediaArtifact } from './r2Store';

const DATA_ROOT = path.resolve(
  process.env.FLOWSTAGE_DATA_DIR ||
    (process.env.K_SERVICE ? path.join(os.tmpdir(), 'flowstage-data') : path.join(process.cwd(), 'data')),
);
export const MEDIA_DIR = path.join(DATA_ROOT, 'media');
export const SEGMENT_CACHE_DIR = path.join(DATA_ROOT, 'segment-cache');

mkdirSync(MEDIA_DIR, { recursive: true });
mkdirSync(SEGMENT_CACHE_DIR, { recursive: true });

const dbPath = path.join(DATA_ROOT, 'flowstage.sqlite');
export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS model_configuration (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version INTEGER NOT NULL,
    configuration TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS model_configuration_history (
    version INTEGER PRIMARY KEY,
    configuration TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS model_provider_secrets (
    profile_id TEXT PRIMARY KEY,
    api_key_enc TEXT,
    api_key_mask TEXT,
    base_url TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'online',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS model_connection_checks (
    profile_id TEXT PRIMARY KEY,
    ok INTEGER NOT NULL,
    detail TEXT NOT NULL,
    profile_hash TEXT NOT NULL,
    checked_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS model_call_events (
    id TEXT PRIMARY KEY,
    feature TEXT NOT NULL,
    profile_id TEXT NOT NULL,
    profile_label TEXT NOT NULL,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    configuration_version INTEGER NOT NULL,
    status TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    duration_ms INTEGER,
    input_tokens INTEGER,
    output_tokens INTEGER,
    estimated_cost REAL,
    currency TEXT NOT NULL,
    error_code TEXT
  );

  CREATE TABLE IF NOT EXISTS creative_skill_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version INTEGER NOT NULL,
    configuration TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS creative_skill_history (
    version INTEGER PRIMARY KEY,
    configuration TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS studio_projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS media_artifacts (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    byte_size INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    filename TEXT NOT NULL,
    duration_sec REAL,
    width INTEGER,
    height INTEGER,
    source_mode TEXT NOT NULL,
    model TEXT,
    metadata TEXT,
    created_at TEXT NOT NULL
  );
`);

const extForMime = (mime: string): string => {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'video/mp4') return 'mp4';
  if (mime === 'video/webm') return 'webm';
  if (mime === 'audio/mpeg') return 'mp3';
  if (mime === 'audio/wav') return 'wav';
  if (mime === 'text/plain' || mime === 'application/x-subrip') return 'srt';
  return 'json';
};

export function saveMediaArtifact(input: {
  projectId: string;
  kind: MediaArtifactRecord['kind'];
  title: string;
  mimeType: string;
  bytes: Buffer;
  durationSec?: number | null;
  width?: number | null;
  height?: number | null;
  sourceMode: MediaArtifactRecord['sourceMode'];
  model?: string;
  metadata?: Record<string, unknown>;
}): MediaArtifactRecord {
  const id = `media_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const sha256 = createHash('sha256').update(input.bytes).digest('hex');
  const ext = extForMime(input.mimeType);
  const filename = `${id}.${ext}`;
  const fullPath = path.join(MEDIA_DIR, filename);
  writeFileSync(fullPath, input.bytes);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO media_artifacts
      (id, project_id, kind, title, mime_type, byte_size, sha256, filename, duration_sec, width, height, source_mode, model, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.projectId,
    input.kind,
    input.title,
    input.mimeType,
    input.bytes.length,
    sha256,
    filename,
    input.durationSec ?? null,
    input.width ?? null,
    input.height ?? null,
    input.sourceMode,
    input.model ?? null,
    input.metadata ? JSON.stringify(input.metadata) : null,
    now,
  );

  return {
    id,
    projectId: input.projectId,
    kind: input.kind,
    title: input.title,
    mimeType: input.mimeType,
    byteSize: input.bytes.length,
    sha256,
    filename,
    durationSec: input.durationSec ?? null,
    width: input.width ?? null,
    height: input.height ?? null,
    sourceMode: input.sourceMode,
    model: input.model,
    metadata: input.metadata,
    createdAt: now,
  };
}

function mapArtifactRow(row: any): MediaArtifactRecord {
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    kind: row.kind,
    title: String(row.title),
    mimeType: String(row.mime_type),
    byteSize: Number(row.byte_size),
    sha256: String(row.sha256),
    filename: String(row.filename),
    durationSec: row.duration_sec !== null ? Number(row.duration_sec) : null,
    width: row.width !== null ? Number(row.width) : null,
    height: row.height !== null ? Number(row.height) : null,
    sourceMode: row.source_mode,
    model: row.model ? String(row.model) : undefined,
    metadata: row.metadata ? JSON.parse(String(row.metadata)) : undefined,
    createdAt: String(row.created_at),
  };
}

export function getMediaArtifact(id: string): MediaArtifactRecord | null {
  const row = db.prepare('SELECT * FROM media_artifacts WHERE id = ?').get(id) as any;
  return row ? mapArtifactRow(row) : null;
}

export function readMediaBytes(id: string): { record: MediaArtifactRecord; bytes: Buffer; filePath: string } | null {
  const record = getMediaArtifact(id);
  if (!record) return null;
  const filePath = path.join(MEDIA_DIR, path.basename(record.filename));
  if (!existsSync(filePath)) return null;
  return { record, bytes: readFileSync(filePath), filePath };
}

export function listProjectArtifacts(projectId: string): MediaArtifactRecord[] {
  const rows = db
    .prepare('SELECT * FROM media_artifacts WHERE project_id = ? ORDER BY created_at DESC LIMIT 200')
    .all(projectId) as any[];
  return rows.map(mapArtifactRow);
}

function upsertMediaMetadataRow(record: MediaArtifactRecord): void {
  db.prepare(
    `INSERT OR REPLACE INTO media_artifacts
      (id, project_id, kind, title, mime_type, byte_size, sha256, filename, duration_sec, width, height, source_mode, model, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    record.id,
    record.projectId,
    record.kind,
    record.title,
    record.mimeType,
    record.byteSize,
    record.sha256,
    record.filename,
    record.durationSec ?? null,
    record.width ?? null,
    record.height ?? null,
    record.sourceMode,
    record.model ?? null,
    record.metadata ? JSON.stringify(record.metadata) : null,
    record.createdAt,
  );
}

/**
 * Save media locally (SQLite + disk) AND permanently sync its full binary to Cloudflare R2
 * (or fallback to Firestore chunks only when R2 is not configured).
 * Survives Cloud Run restarts, scale-to-zero, and new revision deployments without hitting Firestore limits.
 */
export async function saveMediaArtifactAndSync(input: {
  projectId: string;
  kind: MediaArtifactRecord['kind'];
  title: string;
  mimeType: string;
  bytes: Buffer;
  durationSec?: number | null;
  width?: number | null;
  height?: number | null;
  sourceMode: MediaArtifactRecord['sourceMode'];
  model?: string;
  metadata?: Record<string, unknown>;
}): Promise<MediaArtifactRecord> {
  const record = saveMediaArtifact(input);
  if (isR2PersistenceActive()) {
    await r2SaveMediaArtifact(record, input.bytes);
  } else {
    await cloudSaveMediaArtifact(record, input.bytes);
  }
  return record;
}

const inflightCloudMediaReads = new Map<
  string,
  Promise<{ record: MediaArtifactRecord; bytes: Buffer; filePath: string } | null>
>();

/**
 * Read media bytes from local cache first; on miss (e.g. after Cloud Run revision rollout),
 * transparently restore the full binary from Cloudflare R2 (or legacy Firestore with auto-migration to R2)
 * and cache it locally for instant replay.
 */
export async function ensureMediaBytes(
  id: string,
): Promise<{ record: MediaArtifactRecord; bytes: Buffer; filePath: string } | null> {
  const local = readMediaBytes(id);
  if (local) return local;

  const existing = inflightCloudMediaReads.get(id);
  if (existing) return existing;

  const promise = (async () => {
    try {
      // 1. Primary: Cloudflare R2 Object Storage
      if (isR2PersistenceActive()) {
        const fromR2 = await r2ReadMediaArtifact(id);
        if (fromR2) {
          const existingMeta = getMediaArtifact(id);
          const record: MediaArtifactRecord = {
            ...(existingMeta || fromR2.record),
            ...fromR2.record,
            id,
            filename: fromR2.record.filename || existingMeta?.filename || `${id}.${extForMime(fromR2.record.mimeType)}`,
          };
          const filePath = path.join(MEDIA_DIR, path.basename(record.filename));
          writeFileSync(filePath, fromR2.bytes);
          upsertMediaMetadataRow(record);
          return { record, bytes: fromR2.bytes, filePath };
        }
      }

      // 2. Legacy fallback: Firestore chunked blobs (auto-migrates to R2 on read!)
      const cloud = await cloudReadMediaArtifact(id);
      if (!cloud) return null;
      const record: MediaArtifactRecord = {
        id: cloud.record.id,
        projectId: cloud.record.projectId,
        kind: cloud.record.kind as MediaArtifactRecord['kind'],
        title: cloud.record.title,
        mimeType: cloud.record.mimeType,
        byteSize: cloud.record.byteSize,
        sha256: cloud.record.sha256,
        filename: cloud.record.filename,
        durationSec: cloud.record.durationSec,
        width: cloud.record.width,
        height: cloud.record.height,
        sourceMode: cloud.record.sourceMode as MediaArtifactRecord['sourceMode'],
        model: cloud.record.model,
        metadata: cloud.record.metadata,
        createdAt: cloud.record.createdAt,
      };
      const filePath = path.join(MEDIA_DIR, path.basename(record.filename));
      writeFileSync(filePath, cloud.bytes);
      upsertMediaMetadataRow(record);
      if (isR2PersistenceActive()) {
        void r2SaveMediaArtifact(record, cloud.bytes);
      }
      return { record, bytes: cloud.bytes, filePath };
    } finally {
      inflightCloudMediaReads.delete(id);
    }
  })();

  inflightCloudMediaReads.set(id, promise);
  return promise;
}

/**
 * Hydrate media_artifacts metadata rows from Cloudflare R2 and Firestore on server boot
 * so project artifact lists immediately reflect all persisted media across deployments.
 */
export async function hydrateMediaMetadataFromCloud(): Promise<void> {
  const [r2Items, fsItems] = await Promise.all([
    isR2PersistenceActive() ? r2ListMediaMetadata() : Promise.resolve([]),
    cloudListMediaMetadata(),
  ]);

  let count = 0;
  for (const item of r2Items) {
    if (!getMediaArtifact(item.id)) {
      upsertMediaMetadataRow(item);
      count++;
    }
  }
  for (const item of fsItems) {
    if (!getMediaArtifact(item.id)) {
      upsertMediaMetadataRow({
        id: item.id,
        projectId: item.projectId,
        kind: item.kind as MediaArtifactRecord['kind'],
        title: item.title,
        mimeType: item.mimeType,
        byteSize: item.byteSize,
        sha256: item.sha256,
        filename: item.filename,
        durationSec: item.durationSec,
        width: item.width,
        height: item.height,
        sourceMode: item.sourceMode as MediaArtifactRecord['sourceMode'],
        model: item.model,
        metadata: item.metadata,
        createdAt: item.createdAt,
      });
      count++;
    }
  }
  console.log(
    `[CloudStore] Hydrated ${count} media artifact metadata records (R2: ${r2Items.length}, Firestore legacy: ${fsItems.length}).`,
  );
}

