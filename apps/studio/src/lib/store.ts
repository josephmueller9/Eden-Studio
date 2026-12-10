/**
 * Application state: the open project (with undo/redo history), autosave to IndexedDB,
 * automatic snapshots, and a few UI-wide settings.
 */
import { useSyncExternalStore } from 'react';
import { createId, History, type Draft, type EdenProject } from '@eden/core';
import { db, type Snapshot } from './db';

type Listener = () => void;

export class Store<T> {
  private listeners = new Set<Listener>();
  constructor(private value: T) {}
  get(): T {
    return this.value;
  }
  set(next: T | ((prev: T) => T)): void {
    this.value = typeof next === 'function' ? (next as (p: T) => T)(this.value) : next;
    this.listeners.forEach((l) => l());
  }
  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
}

export function useStore<T, S>(store: Store<T>, selector: (v: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()), () => selector(store.get()));
}

export type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'error';

export interface ProjectState {
  project: EdenProject | null;
  savedRevision: number;
  saveStatus: SaveStatus;
  saveError: string | null;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string;
  redoLabel?: string;
  /** Increments on every change; used to trigger re-renders and rebuilds. */
  version: number;
}

export const projectState = new Store<ProjectState>({
  project: null,
  savedRevision: 0,
  saveStatus: 'saved',
  saveError: null,
  canUndo: false,
  canRedo: false,
  version: 0,
});

let history: History<EdenProject> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let changesSinceSnapshot = 0;
let lastSnapshotAt = 0;
const AUTO_SNAPSHOT_EVERY = 25;
const AUTO_SNAPSHOT_MINUTES = 10;
const AUTO_SNAPSHOT_KEEP = 30;

function publish(saveStatus?: SaveStatus): void {
  projectState.set((s) => ({
    ...s,
    project: history?.state ?? null,
    canUndo: history?.canUndo ?? false,
    canRedo: history?.canRedo ?? false,
    undoLabel: history?.undoLabel?.replace(/^~/, ''),
    redoLabel: history?.redoLabel?.replace(/^~/, ''),
    saveStatus: saveStatus ?? s.saveStatus,
    version: s.version + 1,
  }));
}

export function currentProject(): EdenProject {
  if (!history) throw new Error('No project open');
  return history.state;
}

export async function openProject(id: string): Promise<boolean> {
  const stored = await db.getProject(id);
  if (!stored) return false;
  history = new History(stored.project);
  changesSinceSnapshot = 0;
  lastSnapshotAt = Date.now();
  projectState.set((s) => ({ ...s, savedRevision: stored.revision, saveStatus: 'saved', saveError: null }));
  publish('saved');
  return true;
}

export function closeProject(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    void saveNow();
  }
  history = null;
  publish('saved');
}

export async function saveProjectDocument(project: EdenProject): Promise<void> {
  await db.putProject({ id: project.id, name: project.name, updatedAt: project.updatedAt, revision: project.revision, project });
}

/** Apply a labelled change to the open project (one undo step) and schedule an autosave. */
export function update(label: string, recipe: (draft: Draft<EdenProject>) => void): void {
  if (!history) return;
  const before = history.state;
  history.apply(label, recipe);
  if (history.state === before) return;
  changesSinceSnapshot++;
  scheduleSave();
  publish('unsaved');
}

export function undo(): void {
  if (!history?.canUndo) return;
  history.undo();
  scheduleSave();
  publish('unsaved');
}

export function redo(): void {
  if (!history?.canRedo) return;
  history.redo();
  scheduleSave();
  publish('unsaved');
}

/** Replace the whole document (restore, sync); recorded as one undoable step. */
export function replaceProject(label: string, next: EdenProject): void {
  update(label, (d) => {
    const draft = d as unknown as Record<string, unknown>;
    for (const k of Object.keys(draft)) delete draft[k];
    Object.assign(draft, structuredClone(next));
  });
}

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveNow(), 400);
}

export async function saveNow(): Promise<void> {
  saveTimer = null;
  if (!history) return;
  const state = projectState.get();
  const revision = state.savedRevision + 1;
  const doc: EdenProject = { ...history.state, revision, updatedAt: new Date().toISOString() };
  projectState.set((s) => ({ ...s, saveStatus: 'saving' }));
  try {
    await saveProjectDocument(doc);
    projectState.set((s) => ({ ...s, savedRevision: revision, saveStatus: s.saveStatus === 'saving' ? 'saved' : s.saveStatus, saveError: null }));
    if (changesSinceSnapshot >= AUTO_SNAPSHOT_EVERY || Date.now() - lastSnapshotAt > AUTO_SNAPSHOT_MINUTES * 60000) {
      changesSinceSnapshot = 0;
      lastSnapshotAt = Date.now();
      await createSnapshot('Automatic snapshot', 'auto');
    }
  } catch (e) {
    projectState.set((s) => ({ ...s, saveStatus: 'error', saveError: e instanceof Error ? e.message : String(e) }));
  }
}

/** The document as it will be saved/exported (current revision number applied). */
export function documentForExport(): EdenProject {
  const s = projectState.get();
  return { ...currentProject(), revision: s.savedRevision, updatedAt: new Date().toISOString() };
}

export async function createSnapshot(label: string, kind: Snapshot['kind'] = 'manual'): Promise<Snapshot | null> {
  if (!history) return null;
  const project = documentForExport();
  const sn: Snapshot = { id: createId('snp'), projectId: project.id, at: new Date().toISOString(), label, kind, revision: project.revision, project };
  await db.putSnapshot(sn);
  if (kind === 'auto') {
    const autos = (await db.listSnapshots(project.id)).filter((s) => s.kind === 'auto');
    for (const old of autos.slice(AUTO_SNAPSHOT_KEEP)) await db.deleteSnapshot(old.id);
  }
  return sn;
}

// ------------------------------------------------------------------ assets

const assetUrls = new Map<string, string>();

export async function addAsset(projectId: string, name: string, mime: string, bytes: ArrayBuffer): Promise<string> {
  const id = createId('ast');
  await db.putAsset({ id, projectId, name, mime, bytes });
  return id;
}

export async function assetUrl(id: string): Promise<string | null> {
  const cached = assetUrls.get(id);
  if (cached) return cached;
  const a = await db.getAsset(id);
  if (!a) return null;
  const url = URL.createObjectURL(new Blob([a.bytes], { type: a.mime }));
  assetUrls.set(id, url);
  return url;
}

// ------------------------------------------------------------------ UI settings

export interface UiState {
  showAdvanced: boolean;
  online: boolean;
}

export const uiState = new Store<UiState>({
  showAdvanced: false,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
});

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => uiState.set((s) => ({ ...s, online: true })));
  window.addEventListener('offline', () => uiState.set((s) => ({ ...s, online: false })));
  window.addEventListener('beforeunload', () => {
    if (saveTimer) void saveNow();
  });
}

export function useProject(): EdenProject | null {
  return useStore(projectState, (s) => s.project);
}

export function useProjectState(): ProjectState {
  return useStore(projectState, (s) => s);
}
