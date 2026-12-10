/**
 * Eden sync server: a small local HTTP server (Node built-ins only) that
 *
 *  - stores project revisions so several devices can sync (optimistic concurrency: every write
 *    names the revision it is based on; a stale write gets 409 with the current document, so
 *    nothing is ever silently overwritten),
 *  - keeps project assets (imported map images) so other devices can download them,
 *  - compiles build manifests with @eden/core for the Unity bridge,
 *  - relays commands (generate / play / stop) from the studio to the Unity editor, which polls
 *    with heartbeats and reports results,
 *  - optionally serves the built studio, so phones on the same network can open it.
 *
 * Every /api route except /api/health requires `Authorization: Bearer <token>`.
 * Project data is JSON only; nothing from a project is ever executed.
 */
import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { promises as fs, existsSync, mkdirSync } from 'node:fs';
import { join, normalize, resolve, sep, extname } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { buildManifest, migrateProject, type EdenProject } from '@eden/core';

export const SERVER_VERSION = '0.1.0';
const MAX_BODY = 64 * 1024 * 1024;
const KEEP_REVISIONS = 50;
const UNITY_TIMEOUT_MS = 10_000;
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;

export interface SyncServerOptions {
  dataDir: string;
  token: string;
  /** Directory of the built studio to serve at / (optional). */
  staticDir?: string;
  log?: (msg: string) => void;
}

export interface UnityCommandResult {
  ok: boolean;
  message: string;
  at?: string;
  report?: Record<string, unknown>;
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

interface UnityState {
  lastSeen: number;
  bridgeVersion?: string;
  unityVersion?: string;
  projectPath?: string;
  busy?: boolean;
  lastResult?: UnityCommandResult | null;
}

interface StoredDoc {
  revision: number;
  savedAt: string;
  project: EdenProject;
}

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};

export function generateToken(): string {
  return randomBytes(18).toString('base64url');
}

export class SyncServer {
  readonly server: Server;
  private unity: UnityState = { lastSeen: 0 };
  private commands: UnityCommand[] = [];
  private writeLocks = new Map<string, Promise<unknown>>();
  private log: (msg: string) => void;

  constructor(private opts: SyncServerOptions) {
    if (!opts.token || opts.token.length < 8) throw new Error('The access token must be at least 8 characters.');
    for (const d of ['projects', 'history', 'assets']) mkdirSync(join(opts.dataDir, d), { recursive: true });
    this.log = opts.log ?? (() => {});
    this.server = createHttpServer((req, res) => {
      this.handle(req, res).catch((e: unknown) => {
        const status = e instanceof HttpError ? e.status : 500;
        if (status === 500) this.log(`error: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
        if (!res.headersSent) this.json(res, status, { error: e instanceof Error ? e.message : String(e) });
        else res.end();
      });
    });
  }

  listen(port: number, host = '0.0.0.0'): Promise<number> {
    return new Promise((ok, fail) => {
      this.server.once('error', fail);
      this.server.listen(port, host, () => {
        const addr = this.server.address();
        ok(typeof addr === 'object' && addr ? addr.port : port);
      });
    });
  }

  close(): Promise<void> {
    return new Promise((ok) => this.server.close(() => ok()));
  }

  // ---------------------------------------------------------------- http plumbing

  private cors(res: ServerResponse): void {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Access-Control-Max-Age', '600');
  }

  private json(res: ServerResponse, status: number, body: unknown): void {
    this.cors(res);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }

  private async body(req: IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > MAX_BODY) throw new HttpError(413, 'Request too large.');
      chunks.push(c as Buffer);
    }
    return Buffer.concat(chunks);
  }

  private async jsonBody<T>(req: IncomingMessage): Promise<T> {
    const raw = await this.body(req);
    try {
      return JSON.parse(raw.toString('utf8')) as T;
    } catch {
      throw new HttpError(400, 'The request body is not valid JSON.');
    }
  }

  private authorized(req: IncomingMessage): boolean {
    const h = req.headers.authorization ?? '';
    const m = /^Bearer (.+)$/.exec(h);
    if (!m) return false;
    const a = Buffer.from(m[1]);
    const b = Buffer.from(this.opts.token);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const method = req.method ?? 'GET';
    if (method === 'OPTIONS') {
      this.cors(res);
      res.writeHead(204);
      res.end();
      return;
    }
    if (!url.pathname.startsWith('/api/')) return this.serveStatic(url.pathname, res);
    const parts = url.pathname.split('/').filter(Boolean).slice(1).map(decodeURIComponent);
    if (parts[0] === 'health') return this.json(res, 200, { ok: true, server: 'eden-sync', version: SERVER_VERSION, unity: this.unityStatus() });
    if (!this.authorized(req)) return this.json(res, 401, { error: 'Missing or wrong access token.' });

    // ---- projects
    if (parts[0] === 'projects') {
      if (parts.length === 1 && method === 'GET') return this.json(res, 200, { projects: await this.listProjects() });
      const id = parts[1];
      if (!ID_RE.test(id ?? '')) throw new HttpError(400, 'Invalid project id.');
      if (parts.length === 2 && method === 'GET') {
        const doc = await this.readDoc(id);
        return doc ? this.json(res, 200, { revision: doc.revision, project: doc.project }) : this.json(res, 404, { error: 'No such project.' });
      }
      if (parts.length === 2 && method === 'PUT') {
        const body = await this.jsonBody<{ baseRevision?: unknown; project?: unknown }>(req);
        return this.putProject(id, body, res);
      }
      if (parts[2] === 'manifest' && method === 'GET') {
        const doc = await this.readDoc(id);
        if (!doc) return this.json(res, 404, { error: 'No such project.' });
        const mapId = url.searchParams.get('map') || doc.project.maps[0]?.id;
        if (!mapId || !doc.project.maps.some((m) => m.id === mapId)) throw new HttpError(404, 'No such map in this project.');
        const manifest = buildManifest({ ...doc.project, revision: doc.revision }, mapId);
        return this.json(res, 200, manifest);
      }
      if (parts[2] === 'assets') return this.assets(id, parts[3], method, req, res);
      if (parts[2] === 'history' && method === 'GET') {
        const dir = join(this.opts.dataDir, 'history', id);
        const revs = existsSync(dir) ? (await fs.readdir(dir)).map((f) => Number(f.replace('.json', ''))).filter(Number.isFinite).sort((a, b) => b - a) : [];
        return this.json(res, 200, { revisions: revs });
      }
    }

    // ---- unity bridge relay
    if (parts[0] === 'unity') {
      if (parts[1] === 'status' && method === 'GET') return this.json(res, 200, this.unityStatus());
      if (parts[1] === 'heartbeat' && method === 'POST') {
        const b = await this.jsonBody<Partial<UnityState>>(req);
        this.unity = {
          ...this.unity,
          lastSeen: Date.now(),
          bridgeVersion: str(b.bridgeVersion),
          unityVersion: str(b.unityVersion),
          projectPath: str(b.projectPath),
          busy: !!b.busy,
        };
        const pending = this.commands.filter((c) => c.status === 'queued');
        for (const c of pending) c.status = 'delivered';
        return this.json(res, 200, { commands: pending });
      }
      if (parts[1] === 'commands' && parts.length === 2 && method === 'GET') return this.json(res, 200, { commands: [...this.commands].reverse() });
      if (parts[1] === 'commands' && parts.length === 2 && method === 'POST') {
        const b = await this.jsonBody<{ type?: string; projectId?: string; mapId?: string }>(req);
        if (b.type !== 'generate' && b.type !== 'play' && b.type !== 'stop') throw new HttpError(400, 'Unknown command type.');
        if (!ID_RE.test(b.projectId ?? '') || !ID_RE.test(b.mapId ?? '')) throw new HttpError(400, 'Invalid project or map id.');
        if (b.type !== 'stop') {
          const doc = await this.readDoc(b.projectId!);
          if (!doc) throw new HttpError(404, 'Sync the project to this server before sending it to Unity.');
          if (!doc.project.maps.some((m) => m.id === b.mapId)) throw new HttpError(404, 'No such map in this project.');
        }
        const cmd: UnityCommand = { id: generateToken().slice(0, 12), type: b.type, projectId: b.projectId!, mapId: b.mapId!, createdAt: new Date().toISOString(), status: 'queued' };
        this.commands.push(cmd);
        if (this.commands.length > 200) this.commands.splice(0, this.commands.length - 200);
        return this.json(res, 201, { command: cmd });
      }
      if (parts[1] === 'commands' && parts[3] === 'result' && method === 'POST') {
        const cmd = this.commands.find((c) => c.id === parts[2]);
        if (!cmd) throw new HttpError(404, 'No such command.');
        const b = await this.jsonBody<UnityCommandResult>(req);
        cmd.result = { ok: !!b.ok, message: str(b.message) ?? '', at: new Date().toISOString(), report: typeof b.report === 'object' && b.report ? b.report : undefined };
        cmd.status = cmd.result.ok ? 'done' : 'failed';
        this.unity.lastResult = cmd.result;
        return this.json(res, 200, { command: cmd });
      }
    }
    throw new HttpError(404, 'Not found.');
  }

  // ---------------------------------------------------------------- projects

  private docPath(id: string): string {
    return join(this.opts.dataDir, 'projects', `${id}.json`);
  }

  private async readDoc(id: string): Promise<StoredDoc | null> {
    try {
      return JSON.parse(await fs.readFile(this.docPath(id), 'utf8')) as StoredDoc;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  private async listProjects() {
    const out: { id: string; name: string; revision: number; updatedAt: string }[] = [];
    for (const f of await fs.readdir(join(this.opts.dataDir, 'projects'))) {
      if (!f.endsWith('.json')) continue;
      const doc = await this.readDoc(f.slice(0, -5));
      if (doc) out.push({ id: doc.project.id, name: doc.project.name, revision: doc.revision, updatedAt: doc.savedAt });
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** Serialize writes per project so the revision check and the write are atomic. */
  private async withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.writeLocks.get(id) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.writeLocks.set(
      id,
      next.catch(() => undefined),
    );
    return next;
  }

  private async putProject(id: string, body: { baseRevision?: unknown; project?: unknown }, res: ServerResponse): Promise<void> {
    if (typeof body.baseRevision !== 'number') throw new HttpError(400, 'baseRevision is required.');
    let project: EdenProject;
    try {
      project = migrateProject(body.project);
    } catch (e) {
      throw new HttpError(400, e instanceof Error ? e.message : 'Invalid project.');
    }
    if (project.id !== id) throw new HttpError(400, 'The project id does not match the address.');
    await this.withLock(id, async () => {
      const current = await this.readDoc(id);
      const currentRev = current?.revision ?? 0;
      if (body.baseRevision !== currentRev) {
        this.json(res, 409, { error: 'The project changed on the server since your last sync.', revision: currentRev, project: current?.project ?? null });
        return;
      }
      const doc: StoredDoc = { revision: currentRev + 1, savedAt: new Date().toISOString(), project: { ...project, revision: currentRev + 1 } };
      const tmp = `${this.docPath(id)}.${process.pid}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(doc));
      await fs.rename(tmp, this.docPath(id));
      // revision history
      const hdir = join(this.opts.dataDir, 'history', id);
      await fs.mkdir(hdir, { recursive: true });
      await fs.writeFile(join(hdir, `${doc.revision}.json`), JSON.stringify(doc));
      const old = (await fs.readdir(hdir)).map((f) => Number(f.replace('.json', ''))).filter((n) => Number.isFinite(n) && n <= doc.revision - KEEP_REVISIONS);
      for (const n of old) await fs.rm(join(hdir, `${n}.json`), { force: true });
      this.log(`project ${project.name} (${id}) -> revision ${doc.revision}`);
      this.json(res, 200, { revision: doc.revision });
    });
  }

  private async assets(projectId: string, assetId: string | undefined, method: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const dir = join(this.opts.dataDir, 'assets', projectId);
    if (!assetId) {
      if (method !== 'GET') throw new HttpError(405, 'Method not allowed.');
      const files = existsSync(dir) ? await fs.readdir(dir) : [];
      return this.json(res, 200, { assets: files.filter((f) => f.endsWith('.bin')).map((f) => f.slice(0, -4)) });
    }
    if (!ID_RE.test(assetId)) throw new HttpError(400, 'Invalid asset id.');
    const bin = join(dir, `${assetId}.bin`);
    const meta = join(dir, `${assetId}.meta.json`);
    if (method === 'PUT') {
      const bytes = await this.body(req);
      await fs.mkdir(dir, { recursive: true });
      const mime = String(req.headers['content-type'] ?? 'application/octet-stream');
      await fs.writeFile(bin, bytes);
      await fs.writeFile(meta, JSON.stringify({ mime, name: new URL(req.url ?? '/', 'http://x').searchParams.get('name') ?? assetId, size: bytes.length }));
      return this.json(res, 200, { ok: true, size: bytes.length });
    }
    if (method === 'GET') {
      if (!existsSync(bin)) return this.json(res, 404, { error: 'No such asset.' });
      const m = existsSync(meta) ? (JSON.parse(await fs.readFile(meta, 'utf8')) as { mime: string }) : { mime: 'application/octet-stream' };
      this.cors(res);
      res.writeHead(200, { 'Content-Type': m.mime, 'Cache-Control': 'no-store' });
      res.end(await fs.readFile(bin));
      return;
    }
    throw new HttpError(405, 'Method not allowed.');
  }

  // ---------------------------------------------------------------- unity

  private unityStatus() {
    const connected = Date.now() - this.unity.lastSeen < UNITY_TIMEOUT_MS;
    return {
      connected,
      lastSeen: this.unity.lastSeen ? new Date(this.unity.lastSeen).toISOString() : null,
      bridgeVersion: this.unity.bridgeVersion,
      unityVersion: this.unity.unityVersion,
      projectPath: this.unity.projectPath,
      busy: connected && !!this.unity.busy,
      lastResult: this.unity.lastResult ?? null,
    };
  }

  // ---------------------------------------------------------------- static studio

  private async serveStatic(pathname: string, res: ServerResponse): Promise<void> {
    const root = this.opts.staticDir ? resolve(this.opts.staticDir) : null;
    if (!root || !existsSync(root)) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Eden sync server is running. Build the studio (npm run build) and start with --static apps/studio/dist to serve it here.');
      return;
    }
    let rel: string;
    try {
      rel = decodeURIComponent(pathname);
    } catch {
      throw new HttpError(400, 'Bad path.');
    }
    const file = normalize(join(root, rel === '/' ? 'index.html' : rel));
    if (file !== root && !file.startsWith(root + sep)) throw new HttpError(403, 'Forbidden.');
    let target = file;
    try {
      const st = await fs.stat(target);
      if (st.isDirectory()) target = join(target, 'index.html');
    } catch {
      target = join(root, 'index.html'); // single-page app fallback
    }
    try {
      const data = await fs.readFile(target);
      res.writeHead(200, {
        'Content-Type': MIME[extname(target).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': target.endsWith('index.html') || target.endsWith('sw.js') ? 'no-cache' : 'public, max-age=3600',
      });
      res.end(data);
    } catch {
      throw new HttpError(404, 'Not found.');
    }
  }
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v.slice(0, 500) : undefined;
}
