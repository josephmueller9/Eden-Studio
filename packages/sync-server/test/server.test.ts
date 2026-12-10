import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createArena, createProject } from '@eden/core';
import { SyncServer } from '../src/server.js';

const TOKEN = 'test-token-123456';
let server: SyncServer;
let base: string;
let dir: string;

const api = (path: string, init: RequestInit = {}, token = TOKEN) =>
  fetch(`${base}/api${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'eden-sync-'));
  const staticDir = join(dir, 'static');
  mkdirSync(staticDir);
  writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>studio</title>');
  writeFileSync(join(dir, 'secret.txt'), 'do not serve');
  server = new SyncServer({ dataDir: join(dir, 'data'), token: TOKEN, staticDir });
  const port = await server.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('sync server', () => {
  it('reports health without a token and refuses API calls without the right token', async () => {
    const h = await (await fetch(`${base}/api/health`)).json();
    expect(h.server).toBe('eden-sync');
    expect(h.unity.connected).toBe(false);
    expect((await fetch(`${base}/api/projects`)).status).toBe(401);
    expect((await api('/projects', {}, 'wrong-token-xxxxxx')).status).toBe(401);
    expect((await api('/projects')).status).toBe(200);
  });

  it('stores revisions and refuses stale writes with 409 (never overwrites silently)', async () => {
    const p = createProject('Sync test');
    const put = (project: unknown, baseRevision: number) => api(`/projects/${p.id}`, { method: 'PUT', body: JSON.stringify({ baseRevision, project }) });
    expect((await api(`/projects/${p.id}`)).status).toBe(404);
    const r1 = await put(p, 0);
    expect(r1.status).toBe(200);
    expect((await r1.json()).revision).toBe(1);
    // a second device that also started from revision 0 is refused and receives the current copy
    const stale = await put({ ...p, name: 'Other device' }, 0);
    expect(stale.status).toBe(409);
    const body = await stale.json();
    expect(body.revision).toBe(1);
    expect(body.project.name).toBe('Sync test');
    // based on the newest revision it succeeds
    const r2 = await put({ ...p, name: 'Renamed' }, 1);
    expect((await r2.json()).revision).toBe(2);
    const got = await (await api(`/projects/${p.id}`)).json();
    expect(got.project.name).toBe('Renamed');
    const list = await (await api('/projects')).json();
    expect(list.projects.map((x: { id: string }) => x.id)).toContain(p.id);
    const hist = await (await api(`/projects/${p.id}/history`)).json();
    expect(hist.revisions).toEqual([2, 1]);
  });

  it('rejects invalid documents and mismatched ids', async () => {
    const p = createProject('Bad');
    expect((await api(`/projects/${p.id}`, { method: 'PUT', body: JSON.stringify({ baseRevision: 0, project: { hello: 1 } }) })).status).toBe(400);
    expect((await api(`/projects/other_id`, { method: 'PUT', body: JSON.stringify({ baseRevision: 0, project: p }) })).status).toBe(400);
    expect((await api(`/projects/..%2F..%2Fetc`, { method: 'GET' })).status).toBe(400);
  });

  it('serializes concurrent writes: exactly one of two writers based on the same revision wins', async () => {
    const p = createProject('Race');
    await api(`/projects/${p.id}`, { method: 'PUT', body: JSON.stringify({ baseRevision: 0, project: p }) });
    const [a, b] = await Promise.all([
      api(`/projects/${p.id}`, { method: 'PUT', body: JSON.stringify({ baseRevision: 1, project: { ...p, name: 'A' } }) }),
      api(`/projects/${p.id}`, { method: 'PUT', body: JSON.stringify({ baseRevision: 1, project: { ...p, name: 'B' } }) }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
  });

  it('stores and returns assets', async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    const put = await fetch(`${base}/api/projects/prj_assets/assets/ast_1?name=map.png`, { method: 'PUT', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'image/png' }, body: bytes });
    expect(put.status).toBe(200);
    const list = await (await api('/projects/prj_assets/assets')).json();
    expect(list.assets).toEqual(['ast_1']);
    const got = await api('/projects/prj_assets/assets/ast_1');
    expect(got.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(bytes);
  });

  it('compiles build manifests for Unity', async () => {
    const p = createArena('navigation', {});
    await api(`/projects/${p.id}`, { method: 'PUT', body: JSON.stringify({ baseRevision: 0, project: p }) });
    const m = await (await api(`/projects/${p.id}/manifest?map=${p.maps[0].id}`)).json();
    expect(m.format).toBe('eden-build');
    expect(m.projectRevision).toBe(1);
    expect(m.meshes.find((x: { kind: string }) => x.kind === 'ground')).toBeTruthy();
    expect((await api(`/projects/${p.id}/manifest?map=nope`)).status).toBe(404);
  });

  it('relays commands to Unity and reports results and connection state', async () => {
    const p = createArena('monsters', {});
    await api(`/projects/${p.id}`, { method: 'PUT', body: JSON.stringify({ baseRevision: 0, project: p }) });
    // commands for projects the server does not have are refused
    expect((await api('/unity/commands', { method: 'POST', body: JSON.stringify({ type: 'generate', projectId: 'prj_missing', mapId: p.maps[0].id }) })).status).toBe(404);
    const created = await (await api('/unity/commands', { method: 'POST', body: JSON.stringify({ type: 'generate', projectId: p.id, mapId: p.maps[0].id }) })).json();
    expect(created.command.status).toBe('queued');
    // Unity polls with a heartbeat and receives the queued command once
    const hb = await (await api('/unity/heartbeat', { method: 'POST', body: JSON.stringify({ unityVersion: '2022.3.62f1', projectPath: '/x', bridgeVersion: '0.1.0' }) })).json();
    expect(hb.commands.map((c: { id: string }) => c.id)).toEqual([created.command.id]);
    const hb2 = await (await api('/unity/heartbeat', { method: 'POST', body: JSON.stringify({}) })).json();
    expect(hb2.commands).toEqual([]);
    let st = await (await api('/unity/status')).json();
    expect(st.connected).toBe(true);
    await api(`/unity/commands/${created.command.id}/result`, { method: 'POST', body: JSON.stringify({ ok: true, message: 'Generated', report: { created: 10, updated: 0 } }) });
    st = await (await api('/unity/status')).json();
    expect(st.lastResult.message).toBe('Generated');
    const cmds = await (await api('/unity/commands')).json();
    expect(cmds.commands[0].status).toBe('done');
  });

  it('serves the studio with SPA fallback and blocks path traversal', async () => {
    const index = await fetch(`${base}/`);
    expect(await index.text()).toContain('studio');
    expect(await (await fetch(`${base}/some/route`)).text()).toContain('studio');
    const trav = await fetch(`${base}/..%2Fsecret.txt`);
    expect(await trav.text()).not.toContain('do not serve');
  });

  it('answers CORS preflight including private network access', async () => {
    const r = await fetch(`${base}/api/projects`, { method: 'OPTIONS' });
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-private-network')).toBe('true');
    expect(r.headers.get('access-control-allow-headers')).toContain('Authorization');
  });
});
