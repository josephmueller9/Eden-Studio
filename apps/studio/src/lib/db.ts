/**
 * Local persistence (IndexedDB). Everything a developer creates is stored on their own device
 * first; cloud sync is optional. Stores:
 *  - projects : current document of each project
 *  - assets   : binary files (e.g. the original image of an imported map)
 *  - snapshots: revision history (automatic + manual) for recovery
 *  - sync     : last synchronized copy per project (base for three-way merges)
 */
import type { EdenProject } from '@eden/core';

const DB_NAME = 'eden-studio';
const DB_VERSION = 1;

export interface StoredProject {
  id: string;
  name: string;
  updatedAt: string;
  revision: number;
  project: EdenProject;
}

export interface StoredAsset {
  id: string;
  projectId: string;
  name: string;
  mime: string;
  bytes: ArrayBuffer;
}

export interface Snapshot {
  id: string;
  projectId: string;
  at: string;
  label: string;
  kind: 'auto' | 'manual' | 'safety';
  revision: number;
  project: EdenProject;
}

export interface SyncRecord {
  projectId: string;
  serverUrl: string;
  token: string;
  remoteId: string;
  baseRevision: number;
  base: EdenProject | null;
  lastSyncAt: string | null;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' }).createIndex('projectId', 'projectId');
      if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'id' }).createIndex('projectId', 'projectId');
      if (!db.objectStoreNames.contains('sync')) db.createObjectStore('sync', { keyPath: 'projectId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        const req = fn(s);
        let result: T;
        if (req) req.onsuccess = () => (result = req.result);
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error ?? new Error('Transaction aborted'));
      }),
  );
}

export const db = {
  listProjects: () => tx<StoredProject[]>('projects', 'readonly', (s) => s.getAll() as IDBRequest<StoredProject[]>),
  getProject: (id: string) => tx<StoredProject | undefined>('projects', 'readonly', (s) => s.get(id) as IDBRequest<StoredProject | undefined>),
  putProject: (p: StoredProject) => tx<IDBValidKey>('projects', 'readwrite', (s) => s.put(p)),
  deleteProject: async (id: string) => {
    await tx('projects', 'readwrite', (s) => s.delete(id));
    for (const a of await db.listAssets(id)) await tx('assets', 'readwrite', (s) => s.delete(a.id));
    for (const sn of await db.listSnapshots(id)) await tx('snapshots', 'readwrite', (s) => s.delete(sn.id));
    await tx('sync', 'readwrite', (s) => s.delete(id));
  },
  putAsset: (a: StoredAsset) => tx<IDBValidKey>('assets', 'readwrite', (s) => s.put(a)),
  getAsset: (id: string) => tx<StoredAsset | undefined>('assets', 'readonly', (s) => s.get(id) as IDBRequest<StoredAsset | undefined>),
  listAssets: (projectId: string) =>
    tx<StoredAsset[]>('assets', 'readonly', (s) => s.index('projectId').getAll(projectId) as IDBRequest<StoredAsset[]>),
  putSnapshot: (sn: Snapshot) => tx<IDBValidKey>('snapshots', 'readwrite', (s) => s.put(sn)),
  deleteSnapshot: (id: string) => tx('snapshots', 'readwrite', (s) => s.delete(id)),
  listSnapshots: async (projectId: string) => {
    const all = await tx<Snapshot[]>('snapshots', 'readonly', (s) => s.index('projectId').getAll(projectId) as IDBRequest<Snapshot[]>);
    return all.sort((a, b) => b.at.localeCompare(a.at));
  },
  getSync: (projectId: string) => tx<SyncRecord | undefined>('sync', 'readonly', (s) => s.get(projectId) as IDBRequest<SyncRecord | undefined>),
  putSync: (r: SyncRecord) => tx<IDBValidKey>('sync', 'readwrite', (s) => s.put(r)),
  deleteSync: (projectId: string) => tx('sync', 'readwrite', (s) => s.delete(projectId)),
};
