import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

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

export async function cloudWriteDoc(collectionName: string, docId: string, data: Record<string, unknown>): Promise<void> {
  const fs = getCloudFirestore();
  if (!fs) return;
  try {
    await fs.collection(collectionName).doc(docId).set(
      { ...data, _syncedAt: new Date().toISOString() },
      { merge: true },
    );
  } catch (err) {
    console.warn(`[CloudStore] Write ${collectionName}/${docId} failed:`, err instanceof Error ? err.message : String(err));
  }
}

export async function cloudDeleteDoc(collectionName: string, docId: string): Promise<void> {
  const fs = getCloudFirestore();
  if (!fs) return;
  try {
    await fs.collection(collectionName).doc(docId).delete();
  } catch (err) {
    console.warn(`[CloudStore] Delete ${collectionName}/${docId} failed:`, err instanceof Error ? err.message : String(err));
  }
}

export async function cloudReadCollection(collectionName: string): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const fs = getCloudFirestore();
  if (!fs) return [];
  try {
    const snap = await fs.collection(collectionName).limit(200).get();
    return snap.docs.map((d) => ({ id: d.id, data: d.data() as Record<string, any> }));
  } catch (err) {
    console.warn(`[CloudStore] Read ${collectionName} failed:`, err instanceof Error ? err.message : String(err));
    return [];
  }
}
