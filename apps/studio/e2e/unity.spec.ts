import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { answerQuestions, clickOnMap, createProject, dragOnMap, projectUrl, REPO, storedProject, waitSaved } from './helpers';
import { SYNC_TOKEN, SYNC_URL } from './env';

/**
 * Unity integration from the studio's side. A Unity editor cannot run in this test environment, so:
 *  - the exported project zip is checked file by file (bridge package identical to the repository,
 *    one build manifest per map, auto-generation list, package manifest with the test framework);
 *  - the live connection is driven by a stand-in for the Unity bridge that speaks exactly the protocol
 *    of Editor/EdenBridgeConnection.cs (heartbeat, command delivery, manifest download, result). The
 *    real bridge is verified in Unity with the steps in TESTING.md.
 */

const PACKAGE = join(REPO, 'unity', 'com.edenstudio.bridge');

function packageFiles(dir = PACKAGE): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.') || name.endsWith('~') || name === 'bin' || name === 'obj') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...packageFiles(full));
    else out.push(relative(PACKAGE, full).split('\\').join('/'));
  }
  return out.sort();
}

async function buildSmallMap(page: Page): Promise<{ id: string; mapId: string; width: number }> {
  const id = await createProject(page, 'Unity test');
  await answerQuestions(page, { genre: 'arena', symmetry: 'none' });
  await page.goto(projectUrl(id, 'map'));
  await page.getByTestId('create-map').click();
  await expect(page.getByTestId('map-canvas')).toBeVisible();
  await page.waitForFunction(() => (window as any).__edenView);
  await waitSaved(page);
  const map = (await storedProject(page, id)).maps[0];
  const W = map.width as number;
  const H = map.height as number;
  const at = (fx: number, fy: number) => ({ x: fx * W, y: fy * H });
  await page.getByTestId('tool-rect').click();
  await page.getByTestId('target-cat_walkable').click();
  await dragOnMap(page, [at(0.1, 0.1), at(0.9, 0.9)]);
  await page.getByTestId('target-cat_wall').click();
  await dragOnMap(page, [at(0.45, 0.25), at(0.55, 0.75)]);
  await page.getByTestId('tool-entity').click();
  await page.getByTestId('palette-player-spawn').click();
  const spawn = at(0.25, 0.5);
  await clickOnMap(page, spawn.x, spawn.y);
  await waitSaved(page);
  const stored = (await storedProject(page, id)).maps[0];
  expect(stored.shapes).toHaveLength(2);
  expect(stored.entities.map((e: any) => e.typeId)).toEqual(['player-spawn']);
  return { id, mapId: map.id, width: W };
}

test('export a ready-to-open Unity project', async ({ page }) => {
  const { id, mapId } = await buildSmallMap(page);
  await page.goto(projectUrl(id, 'unity'));
  await expect(page.getByTestId('unity-preflight')).toContainText('meshes');
  const downloadP = page.waitForEvent('download');
  await page.getByTestId('export-unity-project').click();
  const download = await downloadP;
  await expect(page.getByTestId('unity-export-result')).toContainText('1 map(s)');
  expect(download.suggestedFilename()).toBe('unity-test-Unity.zip');
  const zip = unzipSync(new Uint8Array(readFileSync((await download.path())!)));
  const root = 'unity-test-Unity/';
  const names = Object.keys(zip);
  expect(names.every((n) => n.startsWith(root))).toBe(true);
  const file = (p: string) => {
    expect(zip[root + p], p).toBeDefined();
    return strFromU8(zip[root + p]);
  };

  // the bridge package is embedded unchanged, .meta files included (stable GUIDs)
  const embedded = names
    .filter((n) => n.startsWith(`${root}Packages/com.edenstudio.bridge/`))
    .map((n) => n.slice(`${root}Packages/com.edenstudio.bridge/`.length))
    .sort();
  expect(embedded).toEqual(packageFiles());
  for (const rel of ['Runtime/Unity/EdenGame.cs', 'Editor/EdenSceneGenerator.cs', 'Runtime/Resources/EdenStudio/EdenToon.shader', 'package.json']) {
    expect(file(`Packages/com.edenstudio.bridge/${rel}`)).toBe(readFileSync(join(PACKAGE, rel), 'utf8'));
    expect(embedded).toContain(`${rel}.meta`);
  }

  // Unity project skeleton
  expect(file('ProjectSettings/ProjectVersion.txt')).toMatch(/^m_EditorVersion: 20\d\d\.\d/);
  const pm = JSON.parse(file('Packages/manifest.json'));
  expect(pm.dependencies['com.unity.modules.ai']).toBeTruthy();
  expect(pm.dependencies['com.unity.test-framework']).toBeTruthy();
  expect(pm.testables).toEqual(['com.edenstudio.bridge']);

  // one build manifest per map, listed for automatic scene generation
  const auto = JSON.parse(file('Assets/EdenStudio/Data/eden-autogenerate.json'));
  expect(auto.scenes).toHaveLength(1);
  const manifest = JSON.parse(file(auto.scenes[0].manifest));
  expect(manifest.format).toBe('eden-build');
  expect(manifest.mapId).toBe(mapId);
  expect(manifest.contentHash).toBe(auto.scenes[0].contentHash);
  expect(auto.scenes[0].scene).toMatch(/^Assets\/EdenStudio\/Scenes\/.+\.unity$/);
  expect(manifest.meshes.map((m: any) => m.kind).sort()).toEqual(expect.arrayContaining(['ground', 'wall']));
  expect(manifest.entities.map((e: any) => e.typeId)).toEqual(['player-spawn']);
  expect(manifest.navigable.length).toBeGreaterThan(0);
  // JsonUtility cannot read nulls or nested arrays; the bridge relies on this
  const nulls: string[] = [];
  const walk = (v: unknown, path: string, inArray: boolean): void => {
    if (v === null) nulls.push(path);
    else if (Array.isArray(v)) {
      if (inArray) nulls.push(`${path} (nested array)`);
      v.forEach((x, i) => walk(x, `${path}[${i}]`, true));
    } else if (typeof v === 'object') for (const [k, x] of Object.entries(v as object)) walk(x, `${path}.${k}`, false);
  };
  walk(manifest, 'manifest', false);
  expect(nulls).toEqual([]);
  // the portable project file travels with it
  const portable = names.find((n) => n.endsWith('.eden.json'))!;
  expect(strFromU8(zip[portable])).toContain(id);
});

/** Stand-in for the Unity editor's bridge: the same requests EdenBridgeConnection.cs makes. */
class FakeUnityBridge {
  received: any[] = [];
  manifests: any[] = [];
  private timer: NodeJS.Timeout | null = null;
  constructor(private readonly url: string, private readonly token: string) {}
  private async call(method: string, path: string, body?: unknown): Promise<any> {
    const res = await fetch(this.url + path, {
      method,
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return res.json();
  }
  start(): void {
    const beat = async () => {
      const reply = await this.call('POST', '/api/unity/heartbeat', { bridgeVersion: '0.1.0', unityVersion: '2022.3.62f1 (stand-in)', projectPath: '/stand-in/UnityProject', busy: false });
      for (const c of reply.commands) await this.execute(c);
    };
    const loop = () => void beat().finally(() => (this.timer = setTimeout(loop, 500)));
    loop();
  }
  stop(): void {
    if (this.timer) clearTimeout(this.timer);
  }
  private async execute(c: { id: string; type: string; projectId: string; mapId: string }): Promise<void> {
    this.received.push(c);
    if (c.type === 'generate' || c.type === 'play') {
      const m = await this.call('GET', `/api/projects/${encodeURIComponent(c.projectId)}/manifest?map=${encodeURIComponent(c.mapId)}`);
      this.manifests.push(m);
      const count = m.meshes.length + m.entities.length;
      await this.call('POST', `/api/unity/commands/${encodeURIComponent(c.id)}/result`, {
        ok: true,
        message: `${m.mapName}: generated (stand-in) from revision ${m.projectRevision}`,
        report: { mapName: m.mapName, mapId: m.mapId, scenePath: 'Assets/EdenStudio/Scenes/stand-in.unity', contentHash: m.contentHash, created: count, updated: 0, unchanged: 0, removed: 0, orphaned: 0, keptManual: 0, locked: 0, userObjects: 0, changes: [], notes: [] },
      });
    } else {
      await this.call('POST', `/api/unity/commands/${encodeURIComponent(c.id)}/result`, { ok: true, message: 'Stopped play mode (stand-in)', report: {} });
    }
  }
}

test('live Unity connection: edit while disconnected, reconnect, generate from the newest data', async ({ page }) => {
  const { id, mapId, width } = await buildSmallMap(page);
  await page.goto(projectUrl(id, 'settings'));
  await page.getByTestId('sync-url').fill(SYNC_URL);
  await page.getByTestId('sync-token').fill(SYNC_TOKEN);
  await page.getByTestId('sync-now').click();
  await expect(page.getByTestId('sync-status')).toContainText('Sent your changes');

  await page.goto(projectUrl(id, 'unity'));
  const live = page.getByTestId('unity-live');
  await expect(live.getByTestId('unity-status')).toContainText('Unity not connected');

  // Unity is not running: commands wait on the server, and editing continues
  await live.getByTestId('unity-generate').click();
  await expect(live.getByTestId('unity-command').first()).toContainText('queued');
  await page.goto(projectUrl(id, 'map'));
  await page.waitForFunction(() => (window as any).__edenView);
  await page.getByTestId('tool-entity').click();
  await page.getByTestId('palette-structure').click();
  await clickOnMap(page, width * 0.75, width * 0.5);
  await waitSaved(page);

  // Unity connects: it picks up the waiting command
  const unity = new FakeUnityBridge(SYNC_URL, SYNC_TOKEN);
  unity.start();
  try {
    await page.goto(projectUrl(id, 'unity'));
    await expect(live.getByTestId('unity-status')).toContainText('Unity connected');
    await expect(live.getByTestId('unity-status')).toContainText('2022.3.62f1 (stand-in)');
    await expect.poll(() => unity.manifests.length).toBe(1);
    expect(unity.received[0]).toMatchObject({ type: 'generate', projectId: id, mapId });
    // the waiting command was queued before the structure was added and the edit is not synced yet
    expect(unity.manifests[0].entities.map((e: any) => e.typeId)).toEqual(['player-spawn']);

    // generating again first syncs the edit, so Unity reads the newest revision
    await live.getByTestId('unity-generate').click();
    await expect.poll(() => unity.manifests.length).toBe(2);
    const latest = unity.manifests[1];
    expect(latest.entities.map((e: any) => e.typeId).sort()).toEqual(['player-spawn', 'structure']);
    expect(latest.projectRevision).toBeGreaterThan(unity.manifests[0].projectRevision);
    // stable ids: the spawn keeps its id across regenerations, so Unity updates instead of duplicating
    const spawnId = (m: any) => m.entities.find((e: any) => e.typeId === 'player-spawn').id;
    expect(spawnId(latest)).toBe(spawnId(unity.manifests[0]));
    await expect(live.getByTestId('unity-last-result')).toContainText(`generated (stand-in) from revision ${latest.projectRevision}`);
    await expect(live.getByTestId('unity-report')).toContainText(`created ${latest.meshes.length + latest.entities.length}`);
    await expect(live.getByTestId('unity-command').first()).toContainText('done');

    // play and stop are relayed the same way
    await live.getByTestId('unity-play').click();
    await expect.poll(() => unity.received.map((c) => c.type)).toEqual(['generate', 'generate', 'play']);
  } finally {
    unity.stop();
  }
  // Unity disconnects: the studio notices
  await expect(live.getByTestId('unity-status')).toContainText('Unity not connected', { timeout: 30_000 });
});
