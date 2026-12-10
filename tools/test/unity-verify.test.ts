// Tests for the `npm run unity:verify` driver (tools/unity-verify.mjs). Real Unity is not available here, so
// these use a stand-in executable that answers like Unity's command line does. They check the driver (project
// writing, Unity discovery, arguments, result parsing, exit codes), not Unity itself.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import * as core from '@eden/core';
import { SyncServer } from '../../packages/sync-server/src/server';
// @ts-expect-error plain ESM tool without type declarations
import { diagnoseLog, findUnityEditors, liveEdit, main, parseArgs, parseTestResults, playerExecutable, resolveUnityPath } from '../unity-verify.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eden-unity-verify-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const NUNIT = (failed: boolean) => `<?xml version="1.0" encoding="utf-8"?>
<test-run id="2" testcasecount="6" result="${failed ? 'Failed(Child)' : 'Passed'}" total="6" passed="${failed ? 5 : 6}" failed="${failed ? 1 : 0}" inconclusive="0" skipped="0" asserts="0">
  <test-suite type="TestSuite" name="EdenStudio.Editor.Tests">
    <test-case id="1" name="RegenerationIsIdempotent" fullname="EdenStudio.Editor.Tests.EdenGenerationTests.RegenerationIsIdempotent" result="${failed ? 'Failed' : 'Passed'}">
      ${failed ? '<failure><message><![CDATA[nothing new on the second run\n  Expected: 0\n  But was: 3]]></message></failure>' : ''}
    </test-case>
    <test-case id="3" name="ManifestReadsWithJsonUtility" fullname="EdenStudio.Editor.Tests.EdenGenerationTests.ManifestReadsWithJsonUtility" result="Passed" />
  </test-suite>
</test-run>`;

/**
 * A stand-in for the Unity executable: writes results where Unity would and records its arguments. With
 * -edenLive it does what the bridge does against the real sync server (heartbeat, download the manifest of the
 * waiting command, report the result), except in 'fail' mode, where it never connects. With -edenBuildPlayer it
 * "builds" a stand-in player that reports like EdenPlayerCheck.
 */
function fakeUnity(mode: 'pass' | 'fail'): string {
  const file = path.join(tmp, `fake-unity-${mode}.mjs`);
  fs.writeFileSync(
    file,
    `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2);
const val = (n) => a[a.indexOf(n) + 1];
fs.appendFileSync(${JSON.stringify(path.join(tmp, `calls-${mode}.jsonl`))}, JSON.stringify(a) + '\\n');
const proj = val('-projectPath');
for (const f of ['Assets/EdenStudio/Data/eden-autogenerate.json', 'Packages/manifest.json', 'Packages/com.edenstudio.bridge/Editor/EdenVerify.cs', 'ProjectSettings/ProjectVersion.txt'])
  if (!fs.existsSync(path.join(proj, f))) { console.error('missing ' + f); process.exit(9); }
fs.writeFileSync(val('-logFile'), 'fake Unity log\\n${mode === 'fail' ? 'Assets/x.cs(1,1): error CS0103: The name x does not exist\\n' : ''}');
if (a.includes('-runTests')) {
  fs.writeFileSync(val('-testResults'), ${JSON.stringify(NUNIT(false))}${mode === 'fail' ? '.replace(\'passed="6" failed="0"\', \'passed="5" failed="1"\')' : ''});
  process.exit(${mode === 'fail' ? 2 : 0});
}
const list = JSON.parse(fs.readFileSync(path.join(proj, 'Assets/EdenStudio/Data/eden-autogenerate.json'), 'utf8'));
const checks = list.scenes.map((s) => ({ scene: s.mapName, name: 'generate', ok: true, detail: 'fake' }));
if (a.includes('-edenBuildPlayer')) {
  const base = val('-edenBuildPlayer');
  fs.mkdirSync(path.dirname(base), { recursive: true });
  fs.writeFileSync(base + '.mjs', "import fs from 'node:fs'; const a = process.argv.slice(2); const out = a[a.indexOf('-edenPlayerCheck') + 1]; fs.writeFileSync(a[a.indexOf('-logFile') + 1], 'player log'); fs.writeFileSync(out, JSON.stringify({ format: 'eden-player-check', platform: 'LinuxPlayer', finished: true, passed: true, checks: [{ name: 'game starts', ok: true, detail: 'stand-in' }, { name: 'character walks', ok: true, detail: 'came within 0.0 m' }] }));");
  checks.push({ scene: '', name: 'player build', ok: true, detail: 'stand-in' });
}
if (a.includes('-edenLive') && ${mode === 'pass'}) {
  const exp = JSON.parse(fs.readFileSync(val('-edenLive'), 'utf8'));
  const at = exp.link.indexOf('#/connect/');
  const base = exp.link.slice(0, at).replace(/\\/$/, '');
  const token = decodeURIComponent(exp.link.slice(at + '#/connect/'.length));
  const call = async (method, route, body) => (await fetch(base + route, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
  const { commands } = await call('POST', '/api/unity/heartbeat', { bridgeVersion: '0.1.0', unityVersion: 'stand-in', projectPath: proj, busy: false });
  for (const c of commands) {
    const m = await call('GET', '/api/projects/' + c.projectId + '/manifest?map=' + c.mapId);
    const e = m.entities.find((x) => x.id === exp.entityId);
    const arrived = m.projectRevision === exp.revision && Math.abs(e.position.x - exp.x) < 1e-9 && Math.abs(e.position.z - exp.z) < 1e-9;
    checks.push({ scene: exp.mapName, name: 'edit made while Unity was closed arrives', ok: arrived, detail: 'revision ' + m.projectRevision });
    await call('POST', '/api/unity/commands/' + c.id + '/result', { ok: true, message: 'stand-in generated revision ' + m.projectRevision });
  }
}
checks.push({ scene: '', name: 'collision check (play mode)', ok: ${mode === 'pass'}, detail: 'fake | detail' });
fs.writeFileSync(val('-edenVerifyOut'), JSON.stringify({ format: 'eden-verify', unityVersion: '2022.3.62f1', platform: 'LinuxEditor', graphics: 'Vulkan', startedAt: 's', finishedAt: 'f', finished: true, passed: ${mode === 'pass'}, failures: ${mode === 'pass' ? 0 : 1}, checks, reports: [] }));
process.exit(${mode === 'pass' ? 0 : 1});
`,
  );
  fs.chmodSync(file, 0o755);
  return file;
}

describe('unity:verify driver', () => {
  it('parses options', () => {
    const o = parseArgs(['--unity', '/x/Unity', '--skip-play', '--timeout', '5', '--out', 'o']);
    expect(o).toMatchObject({ unity: '/x/Unity', build: true, live: true, skipPlay: true, timeoutMin: 5 });
    expect(parseArgs(['--skip-build', '--skip-live'])).toMatchObject({ build: false, live: false });
    expect(parseArgs(['--build'])).toMatchObject({ build: true });
    expect(o.project).toMatch(/moba-example\.eden\.json$/);
    expect(() => parseArgs(['--nope'])).toThrow(/Unknown option/);
    expect(resolveUnityPath('/Applications/Unity/Hub/Editor/2022.3.62f1/Unity.app', 'darwin')).toBe('/Applications/Unity/Hub/Editor/2022.3.62f1/Unity.app/Contents/MacOS/Unity');
  });

  it('finds Unity Hub installs, preferring 2022.3 LTS, then Unity 6; ignores versions that are too old', () => {
    const home = path.join(tmp, 'home');
    const custom = path.join(tmp, 'custom-editors');
    const mk = (dir: string) => {
      fs.mkdirSync(path.join(dir, 'Editor'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'Editor', 'Unity'), '');
    };
    for (const v of ['2020.3.48f1', '6000.0.23f1', '2022.3.10f1', '6000.1.2f1']) mk(path.join(home, 'Unity/Hub/Editor', v));
    mk(path.join(custom, '2022.3.62f1'));
    fs.mkdirSync(path.join(home, '.config/UnityHub'), { recursive: true });
    fs.writeFileSync(path.join(home, '.config/UnityHub/secondaryInstallPath.json'), JSON.stringify(custom));
    const found = findUnityEditors({}, 'linux', home);
    expect(found.map((e: { version: string }) => e.version)).toEqual(['2022.3.62f1', '2022.3.10f1', '6000.1.2f1', '6000.0.23f1']);
    expect(found[0].path).toBe(path.join(custom, '2022.3.62f1', 'Editor', 'Unity'));
  });

  it('reads NUnit results and explains common Unity log problems', () => {
    const r = parseTestResults(NUNIT(true));
    expect(r).toMatchObject({ total: 6, passed: 5, failed: 1, skipped: 0 });
    expect(r.failures).toEqual([{ name: 'EdenStudio.Editor.Tests.EdenGenerationTests.RegenerationIsIdempotent', message: 'nothing new on the second run' }]);
    expect(parseTestResults('not xml')).toBeNull();
    expect(diagnoseLog('No valid Unity Editor license found')[0]).toMatch(/license/);
    expect(diagnoseLog('Assets/a.cs(3,4): error CS1002: ; expected')[0]).toMatch(/CS1002/);
    expect(diagnoseLog('all good')).toEqual([]);
  });

  it('writes the project, runs tests then verification, and passes when both pass', async () => {
    const out = path.join(tmp, 'out-pass');
    const code = await main(['--unity', fakeUnity('pass'), '--out', out], { core, SyncServer });
    expect(code).toBe(0);
    const calls = fs.readFileSync(path.join(tmp, 'calls-pass.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(expect.arrayContaining(['-batchmode', '-nographics', '-runTests', '-testPlatform', 'EditMode']));
    expect(calls[1]).toEqual(expect.arrayContaining(['-batchmode', '-executeMethod', 'EdenStudio.Editor.EdenVerify.Run', '-edenBuildPlayer', '-edenLive']));
    expect(calls[1]).not.toContain('-nographics');
    expect(calls[1]).not.toContain('-quit');
    const summary = fs.readFileSync(path.join(out, 'unity-verify-summary.md'), 'utf8');
    expect(summary).toContain('# Unity verification: PASSED');
    expect(summary).toContain('6 of 6 passed');
    expect(summary).toContain('fake \\| detail');
    // live connection: the edit made while "Unity" was closed reached it through the real sync server
    expect(summary).toMatch(/\| PASS \| Twin lanes \| edit made while Unity was closed arrives \| revision 2 \|/);
    expect(summary).toContain('- PASS Unity connected to the sync server: Unity stand-in');
    expect(summary).toContain('- PASS waiting command delivered and done: status done: stand-in generated revision 2');
    const expectation = JSON.parse(fs.readFileSync(path.join(out, 'live-expectation.json'), 'utf8'));
    expect(expectation).toMatchObject({ revision: 2, mapName: 'Twin lanes' });
    expect(expectation.link).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#\/connect\/.+/);
    // the built player ran on its own
    expect(summary).toContain('2 of 2 checks passed (LinuxPlayer');
    // the same files the studio's "Download Unity project" puts in its zip
    const dir = path.join(out, 'moba-example-Unity');
    const { project } = core.importPortable(fs.readFileSync(path.join(__dirname, '../../examples/projects/moba-example.eden.json'), 'utf8'));
    expect(fs.existsSync(path.join(dir, 'Assets/EdenStudio/Data', `${core.mapFileName(project, project.maps[0].id)}.eden-build.json`))).toBe(true);
  });

  it('fails (exit code 1) when a test or a check fails, and reports why', async () => {
    const out = path.join(tmp, 'out-fail');
    const code = await main(['--unity', fakeUnity('fail'), '--out', out], { core, SyncServer });
    expect(code).toBe(1);
    const summary = fs.readFileSync(path.join(out, 'unity-verify-summary.md'), 'utf8');
    expect(summary).toContain('# Unity verification: FAILED');
    expect(summary).toContain('5 of 6 passed, 1 failed');
    expect(summary).toContain('**FAIL**');
    // this stand-in never connected: the command is still waiting on the server
    expect(summary).toContain('- **FAIL** Unity connected to the sync server: no heartbeat from Unity');
    expect(summary).toContain('- **FAIL** waiting command delivered and done: status queued');
  });

  it('picks a live edit that stays on the same walkable ground, and finds the built player', () => {
    const { project } = core.importPortable(fs.readFileSync(path.join(__dirname, '../../examples/projects/moba-example.eden.json'), 'utf8'));
    const map = project.maps[0];
    const edit = liveEdit(core, project, map);
    expect(map.entities.find((e) => e.id === edit.entityId)?.typeId).toBe('monster');
    const areas = core.navigableAreas(project, map);
    expect(core.navigableAreaAt(areas, edit.to, 0)).toBe(core.navigableAreaAt(areas, edit.from));
    expect(Math.hypot(edit.to.x - edit.from.x, edit.to.y - edit.from.y)).toBeGreaterThanOrEqual(2);
    expect(playerExecutable('/b/game', 'win32')).toBe('/b/game.exe');
    expect(playerExecutable('/b/game', 'linux')).toBe('/b/game.x86_64');
    expect(playerExecutable('/b/game', 'darwin')).toBe('/b/game.app');
  });

  it('without Unity it writes the project and says how to continue (exit code 3)', async () => {
    const out = path.join(tmp, 'out-none');
    expect(await main(['--unity', path.join(tmp, 'no-such-unity'), '--out', out], { core, SyncServer })).toBe(3);
    expect(fs.existsSync(path.join(out, 'moba-example-Unity/Packages/manifest.json'))).toBe(true);
    expect(await main(['--write-only', '--out', out], { core })).toBe(0);
  });
});
