import type { MediaArtifactRecord } from '../shared/studioTypes';

function getR2Config(): { url: string; token: string } | null {
  const url = (process.env.FLOWSTAGE_R2_GATEWAY_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.FLOWSTAGE_R2_TOKEN || '').trim();
  if (!url || !token) return null;
  return { url, token };
}

export function isR2PersistenceActive(): boolean {
  return Boolean(getR2Config());
}

export async function r2SaveMediaArtifact(record: MediaArtifactRecord, bytes: Buffer): Promise<boolean> {
  const cfg = getR2Config();
  if (!cfg) return false;
  try {
    const metaB64 = Buffer.from(JSON.stringify(record), 'utf8').toString('base64');
    const resp = await fetch(`${cfg.url}/media/${encodeURIComponent(record.id)}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': record.mimeType || 'application/octet-stream',
        'X-FlowStage-Meta': metaB64,
      },
      body: bytes as unknown as BodyInit,
      signal: AbortSignal.timeout(60_000),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      console.warn(`[R2Store] Save ${record.id} HTTP ${resp.status}: ${txt.slice(0, 160)}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(`[R2Store] Save ${record.id} failed:`, err instanceof Error ? err.message : String(err));
    return false;
  }
}

export async function r2ReadMediaArtifact(
  id: string,
): Promise<{ record: MediaArtifactRecord; bytes: Buffer } | null> {
  const cfg = getR2Config();
  if (!cfg) return null;
  try {
    const resp = await fetch(`${cfg.url}/media/${encodeURIComponent(id)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
      },
      signal: AbortSignal.timeout(45_000),
    });
    if (resp.status === 404) return null;
    if (!resp.ok) {
      console.warn(`[R2Store] Read ${id} HTTP ${resp.status}`);
      return null;
    }
    const bytes = Buffer.from(await resp.arrayBuffer());
    const metaHeader = resp.headers.get('x-flowstage-meta');
    let record: MediaArtifactRecord | null = null;
    if (metaHeader) {
      try {
        record = JSON.parse(Buffer.from(metaHeader, 'base64').toString('utf8')) as MediaArtifactRecord;
      } catch {
        record = null;
      }
    }
    if (!record) {
      record = {
        id,
        projectId: '',
        kind: 'video',
        title: id,
        mimeType: resp.headers.get('content-type') || 'application/octet-stream',
        byteSize: bytes.length,
        sha256: '',
        filename: `${id}.bin`,
        durationSec: null,
        width: null,
        height: null,
        sourceMode: 'live_ai',
        createdAt: new Date().toISOString(),
      };
    }
    return { record, bytes };
  } catch (err) {
    console.warn(`[R2Store] Read ${id} failed:`, err instanceof Error ? err.message : String(err));
    return null;
  }
}

export async function r2ListMediaMetadata(): Promise<MediaArtifactRecord[]> {
  const cfg = getR2Config();
  if (!cfg) return [];
  try {
    const resp = await fetch(`${cfg.url}/meta`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
      },
      signal: AbortSignal.timeout(20_000),
    });
    if (!resp.ok) {
      console.warn(`[R2Store] List metadata HTTP ${resp.status}`);
      return [];
    }
    const data = (await resp.json()) as { items?: MediaArtifactRecord[] };
    return Array.isArray(data.items) ? data.items : [];
  } catch (err) {
    console.warn('[R2Store] List metadata failed:', err instanceof Error ? err.message : String(err));
    return [];
  }
}

export async function r2WriteDoc(collectionName: string, docId: string, data: Record<string, unknown>): Promise<boolean> {
  const cfg = getR2Config();
  if (!cfg) return false;
  try {
    const resp = await fetch(
      `${cfg.url}/docs/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...data, _syncedAt: new Date().toISOString() }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!resp.ok) {
      console.warn(`[R2Store] Write doc ${collectionName}/${docId} HTTP ${resp.status}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(`[R2Store] Write doc ${collectionName}/${docId} failed:`, err instanceof Error ? err.message : String(err));
    return false;
  }
}

export async function r2DeleteDoc(collectionName: string, docId: string): Promise<boolean> {
  const cfg = getR2Config();
  if (!cfg) return false;
  try {
    const resp = await fetch(
      `${cfg.url}/docs/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${cfg.token}` },
        signal: AbortSignal.timeout(15_000),
      },
    );
    return resp.ok;
  } catch {
    return false;
  }
}

export async function r2ReadCollection(
  collectionName: string,
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const cfg = getR2Config();
  if (!cfg) return [];
  try {
    const resp = await fetch(`${cfg.url}/docs/${encodeURIComponent(collectionName)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${cfg.token}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (!resp.ok) return [];
    const body = (await resp.json()) as { items?: Array<{ id: string; data: Record<string, any> }> };
    return Array.isArray(body.items) ? body.items : [];
  } catch (err) {
    console.warn(`[R2Store] Read collection ${collectionName} failed:`, err instanceof Error ? err.message : String(err));
    return [];
  }
}

