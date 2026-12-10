/**
 * Optional synchronization with an Eden sync server (packages/sync-server), which also relays
 * commands to the Unity bridge.
 *
 * Safety rules (constitution: "never silently overwrite conflicting changes"):
 * - every push names the revision it was based on; the server refuses (409) when another device
 *   saved in the meantime;
 * - remote changes are combined with local ones by a three-way merge against the last synchronized
 *   copy; changes to the same value on both sides are returned as conflicts for the developer to
 *   decide, and nothing is written until they have;
 * - before local data is replaced by a sync, a safety snapshot is stored.
 */
import { mergeThreeWay, type EdenProject, type MergeConflict } from '@eden/core';
import { db, type SyncRecord } from './db';

export interface ServerInfo {
  ok: boolean;
  server: string;
  version: string;
  unity: UnityStatus | null;
}

export interface UnityStatus {
  connected: boolean;
  lastSeen: string | null;
  bridgeVersion?: string;
  unityVersion?: string;
  projectPath?: string;
  busy?: boolean;
  lastResult?: UnityCommandResult | null;
}

export interface UnityCommand {
  id: string;
  type: 'generate' | 'play' | 'stop';
  projectId: string;
  mapId: string;
  createdAt: string;
  status: 'queued' | 'delivered' | 'done' | 'failed';
  result?: UnityCommandResult;
}

export interface UnityCommandResult {
  ok: boolean;
  message: string;
  at?: string;
  /** The bridge's GenerationReport (Editor/EdenSceneGenerator.cs), as JSON. */
  report?: {
    created?: number;
    updated?: number;
    unchanged?: number;
    removed?: number;
    orphaned?: number;
    keptManual?: number;
    locked?: number;
    userObjects?: number;
    scenePath?: string;
    contentHash?: string;
    changes?: string[];
    notes?: string[];
  };
}

export interface RemoteProjectInfo {
  id: string;
  name: string;
  revision: number;
  updatedAt: string;
}

export class SyncError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}

const LS_KEY = 'eden.syncServer';

export interface ServerConfig {
  url: string;
  token: string;
}

/** The last server the developer connected to (shared by all projects on this device). */
export function loadServerConfig(): ServerConfig | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as ServerConfig) : null;
  } catch {
    return null;
  }
}

export function saveServerConfig(c: ServerConfig | null): void {
  if (c) localStorage.setItem(LS_KEY, JSON.stringify(c));
  else localStorage.removeItem(LS_KEY);
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

async function call<T>(cfg: ServerConfig, method: string, path: string, body?: unknown, raw?: { bytes: ArrayBuffer; mime: string }): Promise<{ status: number; data: T }> {
  let res: Response;
  try {
    res = await fetch(`${normalizeUrl(cfg.url)}/api${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        ...(raw ? { 'Content-Type': raw.mime } : body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: raw ? raw.bytes : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw new SyncError(`Cannot reach the sync server at ${cfg.url}. Is it running, and is this device on the same network? (${e instanceof Error ? e.message : String(e)})`);
  }
  if (res.status === 401) throw new SyncError('The sync server refused the access token. Copy the token shown when the server starts.', 401);
  const ct = res.headers.get('content-type') ?? '';
  const data = (ct.includes('application/json') ? await res.json() : await res.arrayBuffer()) as T;
  if (res.status >= 400 && res.status !== 409 && res.status !== 404) {
    const msg = (data as { error?: string })?.error ?? `HTTP ${res.status}`;
    throw new SyncError(`Sync server error: ${msg}`, res.status);
  }
  return { status: res.status, data };
}

export async function serverInfo(cfg: ServerConfig): Promise<ServerInfo> {
  const { data } = await call<ServerInfo>(cfg, 'GET', '/health');
  if (!data || (data as ServerInfo).server !== 'eden-sync') throw new SyncError('That address answered, but it is not an Eden sync server.');
  // check the token too
  await call(cfg, 'GET', '/projects');
  return data;
}

export async function listRemoteProjects(cfg: ServerConfig): Promise<RemoteProjectInfo[]> {
  const { data } = await call<{ projects: RemoteProjectInfo[] }>(cfg, 'GET', '/projects');
  return data.projects;
}

async function getRemote(cfg: ServerConfig, id: string): Promise<{ revision: number; project: EdenProject } | null> {
  const { status, data } = await call<{ revision: number; project: EdenProject }>(cfg, 'GET', `/projects/${encodeURIComponent(id)}`);
  return status === 404 ? null : data;
}

async function putRemote(cfg: ServerConfig, project: EdenProject, baseRevision: number): Promise<{ ok: true; revision: number } | { ok: false; revision: number; project: EdenProject }> {
  const { status, data } = await call<{ revision: number; project?: EdenProject }>(cfg, 'PUT', `/projects/${encodeURIComponent(project.id)}`, { baseRevision, project });
  if (status === 409) return { ok: false, revision: data.revision, project: data.project! };
  return { ok: true, revision: data.revision };
}

/** Compare documents ignoring bookkeeping fields. */
export function sameContent(a: EdenProject | null | undefined, b: EdenProject | null | undefined): boolean {
  if (!a || !b) return a === b;
  const strip = (p: EdenProject) => JSON.stringify({ ...p, updatedAt: '', revision: 0 });
  return strip(a) === strip(b);
}

async function uploadMissingAssets(cfg: ServerConfig, project: EdenProject): Promise<number> {
  const { data } = await call<{ assets: string[] }>(cfg, 'GET', `/projects/${encodeURIComponent(project.id)}/assets`);
  const have = new Set(data.assets);
  let n = 0;
  for (const a of await db.listAssets(project.id)) {
    if (have.has(a.id)) continue;
    await call(cfg, 'PUT', `/projects/${encodeURIComponent(project.id)}/assets/${encodeURIComponent(a.id)}?name=${encodeURIComponent(a.name)}`, undefined, { bytes: a.bytes, mime: a.mime });
    n++;
  }
  return n;
}

export async function downloadMissingAssets(cfg: ServerConfig, project: EdenProject): Promise<number> {
  let n = 0;
  for (const meta of project.assets) {
    if (await db.getAsset(meta.id)) continue;
    const { status, data } = await call<ArrayBuffer>(cfg, 'GET', `/projects/${encodeURIComponent(project.id)}/assets/${encodeURIComponent(meta.id)}`);
    if (status === 404) continue;
    await db.putAsset({ id: meta.id, projectId: project.id, name: meta.name, mime: meta.mime, bytes: data });
    n++;
  }
  return n;
}

export type SyncOutcome =
  | { kind: 'up-to-date'; revision: number }
  | { kind: 'pushed'; revision: number; assets: number }
  | { kind: 'pulled'; revision: number; project: EdenProject }
  | { kind: 'merged'; revision: number; project: EdenProject }
  | { kind: 'conflicts'; remoteRevision: number; merged: EdenProject; conflicts: MergeConflict[]; remote: EdenProject };

/**
 * Synchronize one project. `local` is the current document. When the outcome carries a project,
 * the caller replaces the open document with it (after taking a safety snapshot).
 */
export async function syncProject(cfg: ServerConfig, local: EdenProject): Promise<SyncOutcome> {
  const rec = await db.getSync(local.id);
  const base = rec && normalizeUrl(rec.serverUrl) === normalizeUrl(cfg.url) ? rec : null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = await getRemote(cfg, local.id);
    if (!remote) {
      const put = await putRemote(cfg, local, 0);
      if (!put.ok) continue;
      const assets = await uploadMissingAssets(cfg, local);
      await recordSync(cfg, local, put.revision);
      return { kind: 'pushed', revision: put.revision, assets };
    }
    const baseDoc = base?.base ?? null;
    const remoteChanged = !base || remote.revision !== base.baseRevision;
    const localChanged = !sameContent(baseDoc, local);
    if (!remoteChanged) {
      if (!localChanged) return { kind: 'up-to-date', revision: remote.revision };
      const put = await putRemote(cfg, local, remote.revision);
      if (!put.ok) continue;
      const assets = await uploadMissingAssets(cfg, local);
      await recordSync(cfg, local, put.revision);
      return { kind: 'pushed', revision: put.revision, assets };
    }
    if (sameContent(remote.project, local)) {
      await recordSync(cfg, local, remote.revision);
      return { kind: 'up-to-date', revision: remote.revision };
    }
    if (!localChanged && baseDoc) {
      await downloadMissingAssets(cfg, remote.project);
      await recordSync(cfg, remote.project, remote.revision);
      return { kind: 'pulled', revision: remote.revision, project: remote.project };
    }
    // both changed (or first sync of a project that exists on both sides): three-way merge
    const { merged, conflicts } = mergeThreeWay<EdenProject>(baseDoc ?? ({} as EdenProject), local, remote.project);
    if (conflicts.length) return { kind: 'conflicts', remoteRevision: remote.revision, merged, conflicts, remote: remote.project };
    const put = await putRemote(cfg, merged, remote.revision);
    if (!put.ok) continue;
    await downloadMissingAssets(cfg, merged);
    await uploadMissingAssets(cfg, merged);
    await recordSync(cfg, merged, put.revision);
    return { kind: 'merged', revision: put.revision, project: merged };
  }
  throw new SyncError('Another device kept saving at the same moment. Try again.');
}

/** Push the developer's resolution of a conflicted merge. */
export async function pushResolved(cfg: ServerConfig, resolved: EdenProject, remoteRevision: number): Promise<SyncOutcome> {
  const put = await putRemote(cfg, resolved, remoteRevision);
  if (!put.ok) throw new SyncError('The project changed on the server again while you were resolving conflicts. Sync again to merge the newest changes.', 409);
  await downloadMissingAssets(cfg, resolved);
  await uploadMissingAssets(cfg, resolved);
  await recordSync(cfg, resolved, put.revision);
  return { kind: 'merged', revision: put.revision, project: resolved };
}

async function recordSync(cfg: ServerConfig, doc: EdenProject, revision: number): Promise<void> {
  const r: SyncRecord = {
    projectId: doc.id,
    serverUrl: normalizeUrl(cfg.url),
    token: '',
    remoteId: doc.id,
    baseRevision: revision,
    base: doc,
    lastSyncAt: new Date().toISOString(),
  };
  await db.putSync(r);
}

export async function getSyncRecord(projectId: string): Promise<SyncRecord | undefined> {
  return db.getSync(projectId);
}

/** Copy a project from the server onto this device. */
export async function cloneRemote(cfg: ServerConfig, id: string): Promise<EdenProject> {
  const remote = await getRemote(cfg, id);
  if (!remote) throw new SyncError('That project is no longer on the server.', 404);
  if (await db.getProject(id)) throw new SyncError('This project is already on this device. Open it and use Sync instead, so nothing is overwritten.');
  await db.putProject({ id, name: remote.project.name, updatedAt: remote.project.updatedAt, revision: 0, project: remote.project });
  await downloadMissingAssets(cfg, remote.project);
  await recordSync(cfg, remote.project, remote.revision);
  return remote.project;
}

// ------------------------------------------------------------------ Unity bridge relay

export async function unityStatus(cfg: ServerConfig): Promise<UnityStatus> {
  const { data } = await call<UnityStatus>(cfg, 'GET', '/unity/status');
  return data;
}

export async function sendUnityCommand(cfg: ServerConfig, type: UnityCommand['type'], projectId: string, mapId: string): Promise<UnityCommand> {
  const { data } = await call<{ command: UnityCommand }>(cfg, 'POST', '/unity/commands', { type, projectId, mapId });
  return data.command;
}

export async function listUnityCommands(cfg: ServerConfig): Promise<UnityCommand[]> {
  const { data } = await call<{ commands: UnityCommand[] }>(cfg, 'GET', '/unity/commands');
  return data.commands;
}

/** Same-origin server (the studio is being served by the sync server itself)? */
export async function detectSameOriginServer(): Promise<string | null> {
  if (typeof location === 'undefined' || !location.protocol.startsWith('http')) return null;
  try {
    const res = await fetch(`${location.origin}/api/health`);
    const j = (await res.json()) as ServerInfo;
    return j.server === 'eden-sync' ? location.origin : null;
  } catch {
    return null;
  }
}

/** `#/connect/<token>` links printed by the server let a phone connect with one tap. */
export function consumeConnectLink(): boolean {
  const m = /^#\/connect\/([^/]+)/.exec(location.hash);
  if (!m) return false;
  saveServerConfig({ url: location.origin, token: decodeURIComponent(m[1]) });
  history.replaceState(null, '', `${location.pathname}${location.search}#/`);
  return true;
}
