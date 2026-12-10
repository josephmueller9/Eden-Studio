#!/usr/bin/env node
// One-command verification of the Unity side, in real Unity (run it on a computer with Unity installed):
//
//   npm run unity:verify                      # example project, Unity found in Unity Hub's install folders
//   npm run unity:verify -- --unity "<path to the Unity editor>" --project my-game.eden.json --build
//
// Steps:
//  1. writes a Unity project from an Eden project file (.eden.json), exactly like the studio's
//     "Download Unity project" (same code: unityProjectFiles in @eden/core);
//  2. runs the bridge's EditMode tests in Unity (-runTests) and reads the NUnit results;
//  3. while Unity is closed, starts an Eden sync server (as `npm start` does), syncs the project, edits the map
//     and presses "Generate": the command waits for Unity (live connection, TESTING.md step F);
//  4. runs EdenStudio.Editor.EdenVerify.Run in Unity: generates every scene, checks the generated objects,
//     regenerates (no duplicates), runs the simulation on the Unity NavMesh, builds a standalone player,
//     connects to the sync server (for that run only), runs the waiting command and checks the scene shows the
//     edit, then enters play mode, walks the character and watches the collision check;
//  5. stops the sync server and starts the built player on its own (TESTING.md step G): it plays the scene,
//     walks the character and reports back;
//  6. prints a summary and writes it to <out>/unity-verify-summary.md. Exit code 0 only when everything passed.
//
// Options:
//   --project <file>   Eden project file (default: examples/projects/moba-example.eden.json)
//   --out <dir>        working folder (default: tools/.unity-verify); the Unity project goes in <out>/<name>-Unity
//   --unity <path>     Unity editor executable or Unity.app (default: $UNITY_PATH, then Unity Hub's folders)
//   --write-only       only write the Unity project (no Unity needed)
//   --skip-build       do not build and run a standalone player
//   --skip-live        do not check the live connection
//   --skip-tests       skip the EditMode tests
//   --skip-play        skip the play-mode check
//   --nographics       run Unity without a graphics device (shader support is then not checked)
//   --timeout <min>    per Unity run (default 40)
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG = path.join(ROOT, 'unity/com.edenstudio.bridge');

export function parseArgs(argv) {
  const o = { project: path.join(ROOT, 'examples/projects/moba-example.eden.json'), out: path.join(ROOT, 'tools/.unity-verify'), unity: process.env.UNITY_PATH || '', writeOnly: false, build: true, live: true, skipTests: false, skipPlay: false, nographics: false, timeoutMin: 40 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--project') o.project = path.resolve(next());
    else if (a === '--out') o.out = path.resolve(next());
    else if (a === '--unity') o.unity = next();
    else if (a === '--write-only') o.writeOnly = true;
    else if (a === '--build') o.build = true; // the default; kept so older instructions still work
    else if (a === '--skip-build') o.build = false;
    else if (a === '--skip-live') o.live = false;
    else if (a === '--skip-tests') o.skipTests = true;
    else if (a === '--skip-play') o.skipPlay = true;
    else if (a === '--nographics') o.nographics = true;
    else if (a === '--timeout') o.timeoutMin = Number(next()) || 40;
    else if (a === '--help' || a === '-h') o.help = true;
    else throw new Error(`Unknown option ${a} (see --help)`);
  }
  return o;
}

function log(s = '') {
  console.log(s);
}

// ---------------------------------------------------------------- 1. the Unity project

/** Builds a workspace package with TypeScript (through Node itself: `npx` is a .cmd shim on Windows). */
function buildPackage(dir) {
  const tsc = path.join(ROOT, 'node_modules/typescript/bin/tsc');
  const r = spawnSync(process.execPath, [tsc, '-p', dir], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${dir} does not build (tsc -p ${dir}). Run npm install first.`);
}

async function loadCore() {
  buildPackage('packages/core');
  return import(pathToFileURL(path.join(ROOT, 'packages/core/dist/index.js')).href);
}

async function loadSyncServer() {
  buildPackage('packages/sync-server');
  return (await import(pathToFileURL(path.join(ROOT, 'packages/sync-server/dist/server.js')).href)).SyncServer;
}

function readPackageFiles() {
  const out = {};
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) walk(full);
      else out[path.relative(PKG, full).split(path.sep).join('/')] = fs.readFileSync(full, 'utf8');
    }
  };
  walk(PKG);
  return out;
}

export async function writeUnityProject(core, projectFile, outDir) {
  const text = fs.readFileSync(projectFile, 'utf8');
  const { project } = core.importPortable(text);
  const layout = core.unityProjectFiles({ project, portableJson: text, packageFiles: readPackageFiles() });
  const dir = path.join(outDir, layout.root);
  // start clean but keep Unity's Library (import cache) so repeated runs are fast
  if (fs.existsSync(dir)) for (const name of fs.readdirSync(dir)) if (name !== 'Library') fs.rmSync(path.join(dir, name), { recursive: true, force: true });
  fs.rmSync(path.join(dir, 'Library/EdenStudio'), { recursive: true, force: true });
  for (const [rel, content] of Object.entries(layout.files)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return { dir, project, layout };
}

// ---------------------------------------------------------------- 2. finding Unity

function versionKey(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)([abfp])(\d+)/.exec(v) || [];
  const stage = { a: 0, b: 1, f: 2, p: 3 }[m[4]] ?? 0;
  return [Number(m[1]) || 0, Number(m[2]) || 0, Number(m[3]) || 0, stage, Number(m[5]) || 0];
}

function compareVersions(a, b) {
  const x = versionKey(a), y = versionKey(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** Unity editors installed by Unity Hub, best first: 2022.3 LTS, then the newest Unity 6, then other 2021.3+. */
export function findUnityEditors(env = process.env, platform = process.platform, home = os.homedir()) {
  const roots = [];
  const hubConfig = platform === 'darwin' ? path.join(home, 'Library/Application Support/UnityHub') : platform === 'win32' ? path.join(env.APPDATA || path.join(home, 'AppData/Roaming'), 'UnityHub') : path.join(home, '.config/UnityHub');
  try {
    const custom = JSON.parse(fs.readFileSync(path.join(hubConfig, 'secondaryInstallPath.json'), 'utf8'));
    if (typeof custom === 'string' && custom) roots.push(custom);
  } catch {
    // no custom install folder
  }
  if (platform === 'darwin') {
    roots.push('/Applications/Unity/Hub/Editor');
  } else if (platform === 'win32') {
    for (const pf of [env.ProgramFiles, env['ProgramFiles(x86)'], 'C:\\Program Files']) if (pf) roots.push(path.join(pf, 'Unity', 'Hub', 'Editor'));
  } else {
    roots.push(path.join(home, 'Unity/Hub/Editor'));
  }
  const exe = (versionDir) => (platform === 'darwin' ? path.join(versionDir, 'Unity.app/Contents/MacOS/Unity') : platform === 'win32' ? path.join(versionDir, 'Editor', 'Unity.exe') : path.join(versionDir, 'Editor', 'Unity'));
  const found = new Map();
  for (const r of roots) {
    let names = [];
    try {
      names = fs.readdirSync(r);
    } catch {
      continue;
    }
    for (const v of names) {
      const p = exe(path.join(r, v));
      if (/^\d+\.\d+\.\d+/.test(v) && fs.existsSync(p) && !found.has(v)) found.set(v, p);
    }
  }
  const rank = (v) => (v.startsWith('2022.3.') ? 0 : v.startsWith('6000.') ? 1 : compareVersions(v, '2021.3.0f1') >= 0 ? 2 : 3);
  return [...found.entries()].map(([version, exePath]) => ({ version, path: exePath })).filter((e) => rank(e.version) < 3).sort((a, b) => rank(a.version) - rank(b.version) || compareVersions(b.version, a.version));
}

export function resolveUnityPath(given, platform = process.platform) {
  if (!given) return '';
  if (platform === 'darwin' && given.endsWith('.app')) return path.posix.join(given, 'Contents/MacOS/Unity');
  return given;
}

// ---------------------------------------------------------------- 3. running Unity

/**
 * Runs Unity (or a built player) and waits for it without blocking this process, so the sync server running here
 * can answer it meanwhile.
 */
function runUnity(exe, args, logFile, timeoutMin, what = 'Unity') {
  log(`\n$ "${exe}" ${args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`);
  const started = Date.now();
  // A Node script stand-in (the driver's tests) runs through Node: Windows cannot start a script by its shebang.
  const [cmd, cmdArgs] = /\.(mjs|cjs|js)$/i.test(exe) ? [process.execPath, [exe, ...args]] : [exe, args];
  return new Promise((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    const child = spawn(cmd, cmdArgs, { stdio: 'inherit', windowsHide: true });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMin * 60_000);
    child.once('error', (e) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(new Error(`Could not start ${what} (${exe}): ${e.message}`));
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      const text = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
      resolve({ status: timedOut ? null : code, timedOut, seconds: Math.round((Date.now() - started) / 1000), log: text });
    });
  });
}

// ---------------------------------------------------------------- live connection (step F)

/**
 * The map edit made "in the studio" while Unity is closed: a monster camp (or another visited entity) moves a
 * few meters within the same walkable area, so play mode and reachability stay as they were.
 */
export function liveEdit(core, project, map) {
  const order = ['monster', 'boss', 'vendor', 'npc', 'treasure-chest'];
  const areas = core.navigableAreas(project, map);
  const candidates = map.entities.filter((e) => order.includes(e.typeId)).sort((a, b) => order.indexOf(a.typeId) - order.indexOf(b.typeId));
  for (const e of candidates) {
    const home = core.navigableAreaAt(areas, e.position);
    if (home < 0) continue;
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2], [3, 3], [-3, -3]]) {
      const to = { x: e.position.x + dx, y: e.position.y + dy };
      if (to.x < 0 || to.y < 0 || to.x > map.width || to.y > map.height) continue;
      if (core.navigableAreaAt(areas, to, 0) === home) return { entityId: e.id, from: { ...e.position }, to };
    }
  }
  return null;
}

/**
 * Sets up the live-connection check while Unity is closed: a sync server (the one `npm start` runs) holds the
 * project, the map is edited (a second revision) and "Generate" is pressed; the command waits for Unity.
 */
export async function prepareLive(core, SyncServer, project, outDir) {
  const map = project.maps[0];
  const edit = map ? liveEdit(core, project, map) : null;
  if (!edit) return { skipped: 'the project has no monster, vendor or similar entity that can be moved for the check' };
  const dataDir = path.join(outDir, 'live-data');
  fs.rmSync(dataDir, { recursive: true, force: true });
  const token = randomBytes(18).toString('base64url');
  const server = new SyncServer({ dataDir, token });
  const port = await server.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  const close = async () => {
    server.server.closeAllConnections?.();
    await server.close();
  };
  const api = async (method, route, body) => {
    const res = await fetch(base + route, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${method} ${route}: HTTP ${res.status} ${json.error ?? ''}`);
    return json;
  };
  try {
    const first = await api('PUT', `/api/projects/${project.id}`, { baseRevision: 0, project });
    const edited = structuredClone(project);
    edited.maps[0].entities.find((e) => e.id === edit.entityId).position = { ...edit.to };
    const second = await api('PUT', `/api/projects/${project.id}`, { baseRevision: first.revision, project: edited });
    const { command } = await api('POST', '/api/unity/commands', { type: 'generate', projectId: project.id, mapId: map.id });
    const manifest = core.buildManifest({ ...edited, revision: second.revision }, map.id);
    const entity = manifest.entities.find((e) => e.id === edit.entityId);
    const expectation = {
      link: `${base}/#/connect/${encodeURIComponent(token)}`,
      projectId: project.id,
      mapId: map.id,
      mapName: map.name,
      revision: second.revision,
      entityId: edit.entityId,
      entityName: entity.name,
      x: entity.position.x,
      y: entity.position.y,
      z: entity.position.z,
    };
    const file = path.join(outDir, 'live-expectation.json');
    fs.writeFileSync(file, JSON.stringify(expectation, null, 1));
    log(`Sync server on ${base}: "${entity.name}" moved (${edit.from.x.toFixed(1)}, ${edit.from.y.toFixed(1)}) → (${edit.to.x.toFixed(1)}, ${edit.to.y.toFixed(1)}), revision ${second.revision}; a generate command waits for Unity.`);
    return { file, expectation, command, api, close };
  } catch (e) {
    await close();
    throw e;
  }
}

/** What the sync server saw of Unity: the waiting command must have been delivered, run and reported done. */
export async function liveServerChecks(live) {
  const checks = [];
  try {
    const { commands } = await live.api('GET', '/api/unity/commands');
    const status = await live.api('GET', '/api/unity/status');
    const cmd = commands.find((c) => c.id === live.command.id);
    checks.push({ name: 'Unity connected to the sync server', ok: !!status.unityVersion, detail: status.unityVersion ? `Unity ${status.unityVersion}, bridge ${status.bridgeVersion ?? '?'}` : 'no heartbeat from Unity' });
    checks.push({
      name: 'waiting command delivered and done',
      ok: !!cmd && cmd.status === 'done',
      detail: cmd ? `status ${cmd.status}${cmd.result ? `: ${cmd.result.message}` : ''}` : 'the command is gone',
    });
  } catch (e) {
    checks.push({ name: 'sync server', ok: false, detail: e instanceof Error ? e.message : String(e) });
  }
  return checks;
}

// ---------------------------------------------------------------- standalone player (step G)

/** The executable of a player built at `base` (EdenVerify adds the platform's extension). */
export function playerExecutable(base, platform = process.platform) {
  if (fs.existsSync(`${base}.mjs`)) return `${base}.mjs`; // the driver tests' stand-in
  if (platform === 'win32') return `${base}.exe`;
  if (platform === 'darwin') {
    const macos = `${base}.app/Contents/MacOS`;
    const names = fs.existsSync(macos) ? fs.readdirSync(macos) : [];
    return names.length ? path.join(macos, names[0]) : `${base}.app`;
  }
  return `${base}.x86_64`;
}

/** Recognisable problems in a Unity log, explained. */
export function diagnoseLog(text) {
  const out = [];
  if (/No valid Unity Editor license|com\.unity\.editor\.headless|License is not active|Failed to activate\/update license/i.test(text))
    out.push('Unity has no active license on this computer. Open Unity Hub, sign in, and add a license (Personal is free) under Preferences > Licenses, then run this again.');
  if (/Scripts have compiler errors|error CS\d{4}/.test(text)) {
    const lines = [...new Set(text.split(/\r?\n/).filter((l) => /error CS\d{4}/.test(l)))].slice(0, 15);
    out.push(`C# compile errors:\n  ${lines.join('\n  ')}`);
  }
  if (/Cannot connect to the Unity Package Manager|An error occurred while resolving packages|Unable to add package/i.test(text))
    out.push('Unity could not resolve packages (com.unity.test-framework is downloaded from Unity on first open). Check the internet connection, then run again.');
  if (/It looks like another Unity instance is running with this project open/i.test(text)) out.push('Another Unity instance has this project open. Close it and run again.');
  return out;
}

/** Totals and failures from an NUnit 3 result file written by Unity's -runTests. */
export function parseTestResults(xml) {
  const run = /<test-run\b([^>]*)>/.exec(xml);
  if (!run) return null;
  const attr = (s, name) => {
    const m = new RegExp(`\\b${name}="([^"]*)"`).exec(s);
    return m ? m[1] : '';
  };
  const failures = [];
  const caseRe = /<test-case\b([^>]*)>([\s\S]*?)<\/test-case>|<test-case\b([^>]*)\/>/g;
  let m;
  while ((m = caseRe.exec(xml))) {
    const a = m[1] ?? m[3];
    if (attr(a, 'result') !== 'Failed') continue;
    const msg = /<message>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/message>/.exec(m[2] ?? '');
    failures.push({ name: attr(a, 'fullname') || attr(a, 'name'), message: (msg ? msg[1] : '').trim().split('\n')[0] });
  }
  return { total: Number(attr(run[1], 'total')), passed: Number(attr(run[1], 'passed')), failed: Number(attr(run[1], 'failed')), skipped: Number(attr(run[1], 'skipped')), result: attr(run[1], 'result'), failures };
}

// ---------------------------------------------------------------- main

export async function main(argv, deps = {}) {
  const o = parseArgs(argv);
  if (o.help) {
    log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
    return 0;
  }
  fs.mkdirSync(o.out, { recursive: true });
  log('=== Writing the Unity project');
  const core = deps.core ?? (await loadCore());
  const { dir, project, layout } = await writeUnityProject(core, o.project, o.out);
  log(`${project.name}: ${layout.scenes.length} map(s), ${layout.packageFileCount} bridge package files → ${dir}`);
  if (o.writeOnly) return 0;

  let unity = resolveUnityPath(o.unity);
  if (!unity) {
    const editors = findUnityEditors();
    if (editors.length) {
      unity = editors[0].path;
      log(`Using Unity ${editors[0].version} (${unity})${editors.length > 1 ? `; also installed: ${editors.slice(1).map((e) => e.version).join(', ')}` : ''}.`);
    }
  }
  if (!unity || !fs.existsSync(unity)) {
    log(`\nUnity was not found${unity ? ` at ${unity}` : ' in Unity Hub\'s install folders'}. Install Unity 2022.3 LTS with Unity Hub (or Unity 6), sign in to activate a license, then run:`);
    log('  npm run unity:verify -- --unity "<path to Unity>"');
    log('  macOS:   /Applications/Unity/Hub/Editor/<version>/Unity.app');
    log('  Windows: C:\\Program Files\\Unity\\Hub\\Editor\\<version>\\Editor\\Unity.exe');
    log('  Linux:   ~/Unity/Hub/Editor/<version>/Editor/Unity');
    log(`The Unity project is ready in ${dir}; you can also open it in Unity Hub and use Eden Studio > Verify Project.`);
    return 3;
  }

  const summary = { project: project.name, unity, unityProjectPath: dir, tests: null, testsNote: '', verify: null, verifyNote: '', live: null, liveNote: '', player: null, playerNote: '', problems: [] };
  let ok = true;

  if (!o.skipTests) {
    log('\n=== EditMode tests in Unity');
    const results = path.join(o.out, 'editmode-results.xml');
    const logFile = path.join(o.out, 'editmode.log');
    fs.rmSync(results, { force: true });
    const r = await runUnity(unity, ['-batchmode', '-nographics', '-projectPath', dir, '-runTests', '-testPlatform', 'EditMode', '-testResults', results, '-logFile', logFile], logFile, o.timeoutMin);
    const parsed = fs.existsSync(results) ? parseTestResults(fs.readFileSync(results, 'utf8')) : null;
    summary.tests = parsed;
    if (!parsed) {
      ok = false;
      summary.testsNote = r.timedOut ? `timed out after ${o.timeoutMin} min` : `no results (Unity exit code ${r.status}); see ${logFile}`;
      summary.problems.push(...diagnoseLog(r.log));
    } else {
      if (parsed.failed > 0 || parsed.total === 0) ok = false;
      summary.testsNote = `${r.seconds} s`;
    }
  }

  let live = null;
  if (o.live) {
    log('\n=== Live connection: sync the project, edit it and press Generate while Unity is closed');
    try {
      live = await prepareLive(core, deps.SyncServer ?? (await loadSyncServer()), project, o.out);
      if (live.skipped) {
        summary.liveNote = `not checked: ${live.skipped}`;
        live = null;
      }
    } catch (e) {
      ok = false;
      summary.liveNote = `could not start the sync server: ${e instanceof Error ? e.message : e}`;
    }
  } else summary.liveNote = 'skipped (--skip-live)';

  log('\n=== Generate, regenerate, NavMesh simulation, player build, live connection and play mode in Unity');
  const verifyOut = path.join(o.out, 'verify.json');
  const logFile = path.join(o.out, 'verify.log');
  const buildBase = path.join(o.out, 'build', core.safeFileName(project.name));
  fs.rmSync(verifyOut, { force: true });
  if (o.build) fs.rmSync(path.join(o.out, 'build'), { recursive: true, force: true });
  const args = ['-batchmode', '-projectPath', dir, '-executeMethod', 'EdenStudio.Editor.EdenVerify.Run', '-edenVerifyOut', verifyOut, '-logFile', logFile];
  if (o.nographics) args.splice(1, 0, '-nographics');
  if (o.skipPlay) args.push('-edenSkipPlayMode');
  if (o.build) args.push('-edenBuildPlayer', buildBase);
  if (live) args.push('-edenLive', live.file);
  let r;
  try {
    r = await runUnity(unity, args, logFile, o.timeoutMin);
  } finally {
    if (live) {
      summary.live = await liveServerChecks(live);
      if (summary.live.some((c) => !c.ok)) ok = false;
      await live.close(); // step G runs with no Eden Studio and no sync server
    }
  }
  let verify = null;
  try {
    verify = JSON.parse(fs.readFileSync(verifyOut, 'utf8'));
  } catch {
    // no results
  }
  summary.verify = verify;
  if (!verify || !verify.passed) ok = false;
  if (!verify) {
    summary.verifyNote = r.timedOut ? `timed out after ${o.timeoutMin} min` : `no results (Unity exit code ${r.status}); see ${logFile}`;
    for (const p of diagnoseLog(r.log)) if (!summary.problems.includes(p)) summary.problems.push(p);
  } else summary.verifyNote = `${r.seconds} s, Unity exit code ${r.status}`;

  if (o.build) {
    const built = verify?.checks?.find((c) => c.name === 'player build');
    if (!built || !built.ok) {
      summary.playerNote = built ? 'not run: the player build failed' : 'not run: no player was built';
      ok = false;
    } else {
      log('\n=== The built player on its own (no editor, no Eden Studio, no sync server)');
      const exe = playerExecutable(buildBase);
      const playerOut = path.join(o.out, 'player-check.json');
      const playerLog = path.join(o.out, 'player.log');
      fs.rmSync(playerOut, { force: true });
      try {
        const pr = await runUnity(exe, ['-batchmode', '-nographics', '-edenPlayerCheck', playerOut, '-logFile', playerLog], playerLog, Math.min(o.timeoutMin, 10), 'the built player');
        try {
          summary.player = JSON.parse(fs.readFileSync(playerOut, 'utf8'));
        } catch {
          summary.player = null;
        }
        summary.playerNote = summary.player ? `${pr.seconds} s, exit code ${pr.status}` : pr.timedOut ? 'timed out' : `no results (exit code ${pr.status}); see ${playerLog}`;
      } catch (e) {
        summary.playerNote = e instanceof Error ? e.message : String(e);
      }
      if (!summary.player || !summary.player.passed) ok = false;
    }
  } else summary.playerNote = 'skipped (--skip-build)';

  const md = renderSummary(summary, ok);
  fs.writeFileSync(path.join(o.out, 'unity-verify-summary.md'), md);
  log(`\n${md}`);
  log(`Summary written to ${path.join(o.out, 'unity-verify-summary.md')}.`);
  return ok ? 0 : 1;
}

export function renderSummary(s, ok) {
  const lines = [`# Unity verification: ${ok ? 'PASSED' : 'FAILED'}`, ''];
  const v = s.verify;
  lines.push(`- Project: ${s.project} (${s.unityProjectPath})`);
  lines.push(`- Unity: ${v ? `${v.unityVersion} on ${v.platform}, graphics ${v.graphics}` : s.unity}`);
  if (v) lines.push(`- Run: ${v.startedAt} → ${v.finishedAt}`);
  lines.push('');
  lines.push('## EditMode tests');
  if (s.tests) {
    lines.push(`${s.tests.passed} of ${s.tests.total} passed, ${s.tests.failed} failed, ${s.tests.skipped} skipped (${s.testsNote}).`);
    for (const f of s.tests.failures) lines.push(`- FAILED ${f.name}: ${f.message}`);
  } else lines.push(s.testsNote ? `Not run: ${s.testsNote}.` : 'Skipped.');
  lines.push('');
  lines.push('## Inside Unity: generation, NavMesh simulation, player build, live connection and play mode');
  if (v) {
    lines.push(`${v.checks.length - v.failures} of ${v.checks.length} checks passed (${s.verifyNote}).`, '');
    lines.push('| | Map | Check | Detail |', '|---|---|---|---|');
    for (const c of v.checks) lines.push(`| ${c.ok ? 'PASS' : '**FAIL**'} | ${c.scene || '–'} | ${c.name} | ${String(c.detail).replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`);
  } else lines.push(`Not completed: ${s.verifyNote}.`);
  lines.push('', '## Live connection (seen from the sync server)');
  if (s.live) for (const c of s.live) lines.push(`- ${c.ok ? 'PASS' : '**FAIL**'} ${c.name}: ${c.detail}`);
  else lines.push(s.liveNote ? `Not run: ${s.liveNote}.` : 'Not run.');
  lines.push('', '## Standalone player, on its own');
  if (s.player) {
    const passed = s.player.checks.filter((c) => c.ok).length;
    lines.push(`${passed} of ${s.player.checks.length} checks passed (${s.player.platform}, ${s.playerNote}).`, '');
    lines.push('| | Check | Detail |', '|---|---|---|');
    for (const c of s.player.checks) lines.push(`| ${c.ok ? 'PASS' : '**FAIL**'} | ${c.name} | ${String(c.detail).replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`);
  } else lines.push(s.playerNote ? `Not run: ${s.playerNote}.` : 'Not run.');
  if (s.problems.length) {
    lines.push('', '## Problems found in the Unity log');
    for (const p of s.problems) lines.push(`- ${p}`);
  }
  lines.push('');
  return lines.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(2);
    },
  );
}
