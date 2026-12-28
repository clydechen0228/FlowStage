import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { isR2PersistenceActive, r2DeleteDoc, r2ReadCollection, r2WriteDoc } from './r2Store';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

let firestoreDb: Firestore | null = null;
let initAttempted = false;
let cloudActive = false;

function readAppletConfig(): FirebaseAppletConfig | null {
  try {
    const p = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!existsSync(p)) return null;
    return JSON.parse(readFileSync(p, 'utf8')) as FirebaseAppletConfig;
  } catch {
    return null;
  }
}

export function getCloudFirestore(): Firestore | null {
  if (initAttempted) return firestoreDb;
  initAttempted = true;
  if (process.env.NODE_ENV === 'test') return null;

  const cfg = readAppletConfig();
  if (!cfg?.projectId || !cfg?.firestoreDatabaseId) return null;

  try {
    const app = getApps().length ? getApps()[0] : initializeApp({ projectId: cfg.projectId });
    firestoreDb = getFirestore(app, cfg.firestoreDatabaseId);
    cloudActive = true;
    return firestoreDb;
  } catch (err) {
    console.warn('[CloudStore] Firestore Admin unavailable, using local SQLite only:', err instanceof Error ? err.message : String(err));
    firestoreDb = null;
    cloudActive = false;
    return null;
  }
}

export function isCloudPersistenceActive(): boolean {
  getCloudFirestore();
  return cloudActive;
}

export async function verifyFirebaseBearer(authHeader?: string): Promise<{ uid: string; email?: string } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  if (!getCloudFirestore()) return null;
  try {
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    const decoded = await getAuth().verifyIdToken(token);
    return { uid: decoded.uid, email: decoded.email };
  } catch {
    return null;
  }
}

let firestoreWriteQuotaTrippedUntil = 0;

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /RESOURCE_EXHAUSTED|Quota limit exceeded|Free daily write units/i.test(msg);
}

function withFastTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`FIRESTORE_TIMEOUT_${ms}MS`)), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

export async function cloudWriteDoc(collectionName: string, docId: string, data: Record<string, unknown>): Promise<void> {
  const payload = { ...data, _syncedAt: new Date().toISOString() };
  // 1. Primary: Cloudflare R2 JSON document store (no daily free-tier write quota lockouts!)
  if (isR2PersistenceActive()) {
    await r2WriteDoc(collectionName, docId, payload);
  }
  // 2. Secondary mirror: Firestore (best-effort, fail-fast on quota)
  const fs = getCloudFirestore();
  if (!fs || Date.now() < firestoreWriteQuotaTrippedUntil) return;
  try {
    await withFastTimeout(
      fs.collection(collectionName).doc(docId).set(payload, { merge: true }),
      5000,
    );
  } catch (err) {
    if (isQuotaError(err) || (err instanceof Error && err.message.startsWith('FIRESTORE_TIMEOUT_'))) {
      firestoreWriteQuotaTrippedUntil = Date.now() + 30 * 60 * 1000;
      console.warn('[CloudStore] Firestore write quota/timeout hit; R2 remains active for all writes.');
    } else {
      console.warn(`[CloudStore] Write ${collectionName}/${docId} failed:`, err instanceof Error ? err.message : String(err));
    }
  }
}

export async function cloudDeleteDoc(collectionName: string, docId: string): Promise<void> {
  if (isR2PersistenceActive()) {
    await r2DeleteDoc(collectionName, docId);
  }
  const fs = getCloudFirestore();
  if (!fs || Date.now() < firestoreWriteQuotaTrippedUntil) return;
  try {
    await withFastTimeout(fs.collection(collectionName).doc(docId).delete(), 5000);
  } catch (err) {
    if (isQuotaError(err) || (err instanceof Error && err.message.startsWith('FIRESTORE_TIMEOUT_'))) {
      firestoreWriteQuotaTrippedUntil = Date.now() + 30 * 60 * 1000;
    }
    console.warn(`[CloudStore] Delete ${collectionName}/${docId} failed:`, err instanceof Error ? err.message : String(err));
  }
}

export async function cloudReadCollection(collectionName: string): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const [r2Items, fsItems] = await Promise.all([
    isR2PersistenceActive() ? r2ReadCollection(collectionName) : Promise.resolve([]),
    (async () => {
      const fs = getCloudFirestore();
      if (!fs) return [];
      try {
        const snap = await fs.collection(collectionName).limit(200).get();
        return snap.docs.map((d) => ({ id: d.id, data: d.data() as Record<string, any> }));
      } catch (err) {
        console.warn(`[CloudStore] Read ${collectionName} failed:`, err instanceof Error ? err.message : String(err));
        return [];
      }
    })(),
  ]);

  const merged = new Map<string, { id: string; data: Record<string, any> }>();
  for (const item of fsItems) {
    merged.set(item.id, item);
  }
  for (const item of r2Items) {
    const existing = merged.get(item.id);
    if (!existing) {
      merged.set(item.id, item);
    } else {
      const r2Ts = String(item.data?._syncedAt || item.data?.updatedAt || '');
      const fsTs = String(existing.data?._syncedAt || existing.data?.updatedAt || '');
      if (r2Ts >= fsTs) {
        merged.set(item.id, item);
      }
    }
  }
  return Array.from(merged.values());
}

// ============================================================================
// CLOUD MEDIA PERSISTENCE (Chunked native Bytes in Firestore, fail-fast on quota)
// ============================================================================
const MEDIA_COLLECTION = 'flowstage_media_artifacts';
const MEDIA_CHUNK_SIZE = 700 * 1024; // 700 KiB per doc (safely under Firestore's 1 MiB limit)
const MEDIA_MAX_BYTES = 120 * 1024 * 1024; // 120 MiB safety cap per artifact

function toBuffer(raw: unknown): Buffer {
  if (Buffer.isBuffer(raw)) return raw;
  if (raw instanceof Uint8Array) return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
  if (raw && typeof (raw as { toUint8Array?: () => Uint8Array }).toUint8Array === 'function') {
    const u8 = (raw as { toUint8Array: () => Uint8Array }).toUint8Array();
    return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength);
  }
  if (typeof raw === 'string') return Buffer.from(raw, 'base64');
  return Buffer.alloc(0);
}

export async function cloudSaveMediaArtifact(
  record: {
    id: string;
    projectId: string;
    kind: string;
    title: string;
    mimeType: string;
    byteSize: number;
    sha256: string;
    filename: string;
    durationSec?: number | null;
    width?: number | null;
    height?: number | null;
    sourceMode: string;
    model?: string;
    metadata?: Record<string, unknown>;
    createdAt: string;
  },
  bytes: Buffer,
): Promise<boolean> {
  const fs = getCloudFirestore();
  if (!fs || Date.now() < firestoreWriteQuotaTrippedUntil) return false;
  if (bytes.length > MEDIA_MAX_BYTES) {
    console.warn(`[CloudStore] Media ${record.id} (${bytes.length} bytes) exceeds cloud cap, keeping local only.`);
    return false;
  }

  try {
    const docRef = fs.collection(MEDIA_COLLECTION).doc(record.id);
    const chunkCount = Math.max(1, Math.ceil(bytes.length / MEDIA_CHUNK_SIZE));
    const BATCH_CONCURRENCY = 4;

    for (let start = 0; start < chunkCount; start += BATCH_CONCURRENCY) {
      const end = Math.min(chunkCount, start + BATCH_CONCURRENCY);
      const writes: Promise<unknown>[] = [];
      for (let i = start; i < end; i++) {
        const slice = bytes.subarray(i * MEDIA_CHUNK_SIZE, Math.min(bytes.length, (i + 1) * MEDIA_CHUNK_SIZE));
        const chunkId = String(i).padStart(5, '0');
        writes.push(
          docRef.collection('chunks').doc(chunkId).set({
            index: i,
            data: Buffer.from(slice),
          }),
        );
      }
      await withFastTimeout(Promise.all(writes), 8000);
    }

    // Write manifest last so readers only see complete artifacts
    await withFastTimeout(
      docRef.set({
        id: record.id,
        projectId: record.projectId,
        kind: record.kind,
        title: record.title,
        mimeType: record.mimeType,
        byteSize: record.byteSize,
        sha256: record.sha256,
        filename: record.filename,
        durationSec: record.durationSec ?? null,
        width: record.width ?? null,
        height: record.height ?? null,
        sourceMode: record.sourceMode,
        model: record.model ?? null,
        metadataJson: record.metadata ? JSON.stringify(record.metadata) : null,
        createdAt: record.createdAt,
        chunkCount,
        chunkSize: MEDIA_CHUNK_SIZE,
        _syncedAt: new Date().toISOString(),
      }),
      6000,
    );
    return true;
  } catch (err) {
    if (isQuotaError(err) || (err instanceof Error && err.message.startsWith('FIRESTORE_TIMEOUT_'))) {
      firestoreWriteQuotaTrippedUntil = Date.now() + 30 * 60 * 1000;
      console.warn(`[CloudStore] Media ${record.id} cloud sync skipped (Firestore quota/timeout); kept on local disk.`);
    } else {
      console.warn(`[CloudStore] Save media ${record.id} failed:`, err instanceof Error ? err.message : String(err));
    }
    return false;
  }
}

export async function cloudReadMediaArtifact(
  id: string,
): Promise<{
  record: {
    id: string;
    projectId: string;
    kind: string;
    title: string;
    mimeType: string;
    byteSize: number;
    sha256: string;
    filename: string;
    durationSec: number | null;
    width: number | null;
    height: number | null;
    sourceMode: string;
    model?: string;
    metadata?: Record<string, unknown>;
    createdAt: string;
  };
  bytes: Buffer;
} | null> {
  const fs = getCloudFirestore();
  if (!fs) return null;

  try {
    const docRef = fs.collection(MEDIA_COLLECTION).doc(id);
    const snap = await docRef.get();
    if (!snap.exists) return null;
    const data = snap.data() as Record<string, any>;
    const chunkCount = Number(data.chunkCount || 0);
    if (chunkCount <= 0) return null;

    const chunksSnap = await docRef.collection('chunks').orderBy('index', 'asc').get();
    if (chunksSnap.size < chunkCount) {
      console.warn(`[CloudStore] Media ${id} incomplete chunks (${chunksSnap.size}/${chunkCount})`);
      return null;
    }

    const buffers: Buffer[] = [];
    for (const chunkDoc of chunksSnap.docs) {
      buffers.push(toBuffer(chunkDoc.data().data));
    }
    const bytes = Buffer.concat(buffers);
    if (data.byteSize && bytes.length !== Number(data.byteSize)) {
      console.warn(`[CloudStore] Media ${id} byte size mismatch (${bytes.length} vs ${data.byteSize})`);
      return null;
    }

    return {
      record: {
        id: String(data.id || id),
        projectId: String(data.projectId || ''),
        kind: String(data.kind || 'video'),
        title: String(data.title || id),
        mimeType: String(data.mimeType || 'application/octet-stream'),
        byteSize: Number(data.byteSize || bytes.length),
        sha256: String(data.sha256 || ''),
        filename: String(data.filename || `${id}.bin`),
        durationSec: data.durationSec !== undefined && data.durationSec !== null ? Number(data.durationSec) : null,
        width: data.width !== undefined && data.width !== null ? Number(data.width) : null,
        height: data.height !== undefined && data.height !== null ? Number(data.height) : null,
        sourceMode: String(data.sourceMode || 'local_studio'),
        model: data.model ? String(data.model) : undefined,
        metadata: data.metadataJson ? JSON.parse(String(data.metadataJson)) : undefined,
        createdAt: String(data.createdAt || new Date().toISOString()),
      },
      bytes,
    };
  } catch (err) {
    console.warn(`[CloudStore] Read media ${id} failed:`, err instanceof Error ? err.message : String(err));
    return null;
  }
}

export async function cloudListMediaMetadata(): Promise<
  Array<{
    id: string;
    projectId: string;
    kind: string;
    title: string;
    mimeType: string;
    byteSize: number;
    sha256: string;
    filename: string;
    durationSec: number | null;
    width: number | null;
    height: number | null;
    sourceMode: string;
    model?: string;
    metadata?: Record<string, unknown>;
    createdAt: string;
  }>
> {
  const fs = getCloudFirestore();
  if (!fs) return [];
  try {
    const snap = await fs.collection(MEDIA_COLLECTION).limit(500).get();
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, any>;
      return {
        id: String(data.id || d.id),
        projectId: String(data.projectId || ''),
        kind: String(data.kind || 'video'),
        title: String(data.title || d.id),
        mimeType: String(data.mimeType || 'application/octet-stream'),
        byteSize: Number(data.byteSize || 0),
        sha256: String(data.sha256 || ''),
        filename: String(data.filename || `${d.id}.bin`),
        durationSec: data.durationSec !== undefined && data.durationSec !== null ? Number(data.durationSec) : null,
        width: data.width !== undefined && data.width !== null ? Number(data.width) : null,
        height: data.height !== undefined && data.height !== null ? Number(data.height) : null,
        sourceMode: String(data.sourceMode || 'local_studio'),
        model: data.model ? String(data.model) : undefined,
        metadata: data.metadataJson ? JSON.parse(String(data.metadataJson)) : undefined,
        createdAt: String(data.createdAt || new Date().toISOString()),
      };
    });
  } catch (err) {
    console.warn('[CloudStore] List media metadata failed:', err instanceof Error ? err.message : String(err));
    return [];
  }
}

