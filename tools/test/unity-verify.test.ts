// Tests for the `npm run unity:verify` driver (tools/unity-verify.mjs). Real Unity is not available here, so
// these use a stand-in executable that answers like Unity's command line does. They check the driver (project
// writing, Unity discovery, arguments, result parsing, exit codes), not Unity itself.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import * as core from '@eden/core';
// @ts-expect-error plain ESM tool without type declarations
import { diagnoseLog, findUnityEditors, main, parseArgs, parseTestResults, resolveUnityPath } from '../unity-verify.mjs';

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

/** A stand-in for the Unity executable: writes results where Unity would, records its arguments. */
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
    const o = parseArgs(['--unity', '/x/Unity', '--build', '--skip-play', '--timeout', '5', '--out', 'o']);
    expect(o).toMatchObject({ unity: '/x/Unity', build: true, skipPlay: true, timeoutMin: 5 });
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
    const code = await main(['--unity', fakeUnity('pass'), '--out', out, '--build'], { core });
    expect(code).toBe(0);
    const calls = fs.readFileSync(path.join(tmp, 'calls-pass.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(expect.arrayContaining(['-batchmode', '-nographics', '-runTests', '-testPlatform', 'EditMode']));
    expect(calls[1]).toEqual(expect.arrayContaining(['-batchmode', '-executeMethod', 'EdenStudio.Editor.EdenVerify.Run', '-edenBuildPlayer']));
    expect(calls[1]).not.toContain('-nographics');
    expect(calls[1]).not.toContain('-quit');
    const summary = fs.readFileSync(path.join(out, 'unity-verify-summary.md'), 'utf8');
    expect(summary).toContain('# Unity verification: PASSED');
    expect(summary).toContain('6 of 6 passed');
    expect(summary).toContain('fake \\| detail');
    // the same files the studio's "Download Unity project" puts in its zip
    const dir = path.join(out, 'moba-example-Unity');
    const { project } = core.importPortable(fs.readFileSync(path.join(__dirname, '../../examples/projects/moba-example.eden.json'), 'utf8'));
    expect(fs.existsSync(path.join(dir, 'Assets/EdenStudio/Data', `${core.mapFileName(project, project.maps[0].id)}.eden-build.json`))).toBe(true);
  });

  it('fails (exit code 1) when a test or a check fails, and reports why', async () => {
    const out = path.join(tmp, 'out-fail');
    const code = await main(['--unity', fakeUnity('fail'), '--out', out], { core });
    expect(code).toBe(1);
    const summary = fs.readFileSync(path.join(out, 'unity-verify-summary.md'), 'utf8');
    expect(summary).toContain('# Unity verification: FAILED');
    expect(summary).toContain('5 of 6 passed, 1 failed');
    expect(summary).toContain('**FAIL**');
  });

  it('without Unity it writes the project and says how to continue (exit code 3)', async () => {
    const out = path.join(tmp, 'out-none');
    expect(await main(['--unity', path.join(tmp, 'no-such-unity'), '--out', out], { core })).toBe(3);
    expect(fs.existsSync(path.join(out, 'moba-example-Unity/Packages/manifest.json'))).toBe(true);
    expect(await main(['--write-only', '--out', out], { core })).toBe(0);
  });
});
