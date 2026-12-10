#!/usr/bin/env node
// Verifies the Unity bridge package without Unity:
//  1. builds the TypeScript core and generates arena manifests + reference simulation traces;
//  2. checks the manifests only use JSON that Unity's JsonUtility can read;
//  3. compiles the package's pure C# core with the .NET SDK and replays every scenario (parity with TypeScript);
//  4. compiles the whole Runtime and Editor code against Unity's reference assemblies (UnityEngine.dll /
//     UnityEditor.dll from the Unity3D.SDK NuGet package), as Unity would compile the package.
// Usage: node tools/unity-compile-check.mjs [--sim-only] [--compile-only]
// Needs: Node 20+, the .NET 8 SDK (`dotnet`), and network access to api.nuget.org on first run.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scenarios, runReference } from './unity-check/scenarios.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORK = path.join(ROOT, 'tools/.unity-check');
const PKG = path.join(ROOT, 'unity/com.edenstudio.bridge');
const SDK_ID = 'unity3d.sdk';
const SDK_VERSION = '2021.1.14.1';
const args = new Set(process.argv.slice(2));
const doSim = !args.has('--compile-only');
const doCompile = !args.has('--sim-only');

function run(cmd, argv, opts = {}) {
  const r = spawnSync(cmd, argv, { cwd: ROOT, stdio: 'inherit', ...opts });
  if (r.error) throw r.error;
  return r.status ?? 1;
}

function step(title) {
  console.log(`\n=== ${title}`);
}

const failures = [];

function hasDotnet() {
  const r = spawnSync('dotnet', ['--version'], { encoding: 'utf8' });
  return r.status === 0;
}

// ---------------------------------------------------------------- 1. manifests + reference traces

step('Building the TypeScript core');
// tsc through Node itself: `npx` is a .cmd shim on Windows, which spawnSync cannot start without a shell
if (run(process.execPath, [path.join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', 'packages/core']) !== 0) {
  console.error('The core does not build; fix TypeScript errors first.');
  process.exit(1);
}
const core = await import(pathToFileURL(path.join(ROOT, 'packages/core/dist/index.js')).href);

const scenarioDir = path.join(WORK, 'scenarios');
fs.rmSync(scenarioDir, { recursive: true, force: true });
fs.mkdirSync(scenarioDir, { recursive: true });

step('Generating manifests and reference traces (TypeScript simulation)');
const list = scenarios(core);
for (const sc of list) {
  const manifest = core.buildManifest(sc.project, sc.project.maps[0].id, { now: new Date('2026-01-01T00:00:00.000Z') });
  const problems = jsonUtilityProblems(manifest);
  if (problems.length) failures.push(`${sc.name}: manifest is not JsonUtility-compatible: ${problems.slice(0, 5).join('; ')}`);
  const expected = runReference(core, manifest, sc);
  expected.brushTrees = core.brushTrees(manifest);
  fs.writeFileSync(path.join(scenarioDir, `${sc.name}.manifest.json`), JSON.stringify(manifest));
  fs.writeFileSync(path.join(scenarioDir, `${sc.name}.scenario.json`), JSON.stringify({ name: sc.name, seed: sc.seed, autoplay: !!sc.autoplay, ops: sc.ops, checks: sc.checks ?? {} }));
  fs.writeFileSync(path.join(scenarioDir, `${sc.name}.expected.json`), JSON.stringify(expected));
  console.log(`${sc.name}: ${manifest.entities.length} entities, ${manifest.rules.length} rules, ${expected.log.length} reference events`);
}
// manifests for the package's EditMode tests (Tests/Editor), produced by the real core
const testData = path.join(PKG, 'Tests/Editor/Data');
fs.mkdirSync(testData, { recursive: true });
for (const name of ['art-playground-idle', 'monsters-rules', 'navigation-gap', 'minions-lane']) {
  const src = fs.readFileSync(path.join(scenarioDir, `${name}.manifest.json`), 'utf8');
  const dest = path.join(testData, `${name}.eden-build.json`);
  const pretty = JSON.stringify(JSON.parse(src), null, 1) + '\n';
  if (!fs.existsSync(dest) || fs.readFileSync(dest, 'utf8') !== pretty) {
    fs.writeFileSync(dest, pretty);
    console.log(`updated test data ${path.relative(ROOT, dest)}`);
  }
}

run(process.execPath, [path.join(ROOT, 'tools/generate-unity-meta.mjs')]);

const rngSeeds = [1, 2, 12345, 4294967295];
fs.writeFileSync(
  path.join(scenarioDir, 'rng.json'),
  JSON.stringify(rngSeeds.map((seed) => {
    const r = core.createRng(seed);
    return { seed, values: Array.from({ length: 50 }, () => r()) };
  })),
);

/**
 * Unity's JsonUtility cannot read nulls into value fields, nested arrays, dictionaries or top-level arrays.
 * The manifest is designed around those limits; this guards against regressions.
 */
function jsonUtilityProblems(value, where = 'manifest', out = []) {
  if (value === null || value === undefined) out.push(`${where} is null`);
  else if (Array.isArray(value)) {
    value.forEach((v, i) => {
      if (Array.isArray(v)) out.push(`${where}[${i}] is a nested array`);
      else jsonUtilityProblems(v, `${where}[${i}]`, out);
    });
  } else if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) jsonUtilityProblems(v, `${where}.${k}`, out);
  } else if (typeof value === 'number' && !Number.isFinite(value)) out.push(`${where} is not a finite number`);
  return out;
}

const dotnet = hasDotnet();
if (!dotnet) {
  console.error('\nThe .NET SDK (dotnet) is not installed, so the C# checks cannot run. Install the .NET 8 SDK and re-run.');
  process.exit(1);
}

// ---------------------------------------------------------------- 2. C# simulation parity

if (doSim) {
  step('C# simulation parity (dotnet)');
  const dir = path.join(WORK, 'sim');
  fs.mkdirSync(dir, { recursive: true });
  const rel = (p) => path.relative(dir, p).split(path.sep).join('/');
  fs.writeFileSync(
    path.join(dir, 'EdenSimTests.csproj'),
    `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net8.0</TargetFramework>
    <RollForward>Major</RollForward>
    <LangVersion>9.0</LangVersion>
    <Nullable>disable</Nullable>
    <ImplicitUsings>disable</ImplicitUsings>
    <EnableDefaultCompileItems>false</EnableDefaultCompileItems>
    <TreatWarningsAsErrors>false</TreatWarningsAsErrors>
    <InvariantGlobalization>true</InvariantGlobalization>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="${rel(path.join(PKG, 'Runtime/Core'))}/*.cs" />
    <Compile Include="${rel(path.join(ROOT, 'tools/unity-check/SimTests.cs'))}" />
  </ItemGroup>
</Project>
`,
  );
  if (run('dotnet', ['build', '-nologo', '-v', 'q', '-c', 'Release', dir]) !== 0) failures.push('the C# core does not compile');
  else if (run('dotnet', ['run', '--no-build', '-c', 'Release', '--project', dir, '--', scenarioDir]) !== 0) failures.push('C# simulation parity tests failed');
}

// ---------------------------------------------------------------- 3. compile against Unity's assemblies

if (doCompile) {
  step(`Compiling Runtime and Editor code against Unity reference assemblies (${SDK_ID} ${SDK_VERSION})`);
  const refs = await unityReferences();
  if (!refs) failures.push('Unity reference assemblies could not be downloaded');
  else {
    const dir = path.join(WORK, 'compile');
    fs.mkdirSync(path.join(dir, 'runtime'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'editor'), { recursive: true });
    const rel = (from, p) => path.relative(from, p).split(path.sep).join('/');
    const common = `    <TargetFramework>netstandard2.1</TargetFramework>
    <LangVersion>9.0</LangVersion>
    <Nullable>disable</Nullable>
    <ImplicitUsings>disable</ImplicitUsings>
    <EnableDefaultCompileItems>false</EnableDefaultCompileItems>
    <GenerateAssemblyInfo>false</GenerateAssemblyInfo>
    <NoWarn>CS0649;CS0414</NoWarn>`;
    const runtimeDir = path.join(dir, 'runtime');
    fs.writeFileSync(
      path.join(runtimeDir, 'EdenStudio.Runtime.csproj'),
      `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
${common}
    <AssemblyName>EdenStudio.Runtime</AssemblyName>
    <DefineConstants>UNITY_2021_1_OR_NEWER;UNITY_STANDALONE;ENABLE_LEGACY_INPUT_MANAGER</DefineConstants>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="${rel(runtimeDir, path.join(PKG, 'Runtime'))}/**/*.cs" />
    <Reference Include="UnityEngine"><HintPath>${refs.engine}</HintPath><Private>false</Private></Reference>
  </ItemGroup>
</Project>
`,
    );
    const editorDir = path.join(dir, 'editor');
    fs.writeFileSync(
      path.join(editorDir, 'EdenStudio.Editor.csproj'),
      `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
${common}
    <AssemblyName>EdenStudio.Editor</AssemblyName>
    <DefineConstants>UNITY_2021_1_OR_NEWER;UNITY_EDITOR;ENABLE_LEGACY_INPUT_MANAGER</DefineConstants>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="${rel(editorDir, path.join(PKG, 'Editor'))}/**/*.cs" />
    <ProjectReference Include="../runtime/EdenStudio.Runtime.csproj" />
    <Reference Include="UnityEngine"><HintPath>${refs.engine}</HintPath><Private>false</Private></Reference>
    <Reference Include="UnityEditor"><HintPath>${refs.editor}</HintPath><Private>false</Private></Reference>
  </ItemGroup>
</Project>
`,
    );
    const testsDir = path.join(dir, 'tests');
    fs.mkdirSync(testsDir, { recursive: true });
    fs.writeFileSync(
      path.join(testsDir, 'EdenStudio.Editor.Tests.csproj'),
      `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
${common}
    <AssemblyName>EdenStudio.Editor.Tests</AssemblyName>
    <DefineConstants>UNITY_2021_1_OR_NEWER;UNITY_EDITOR;UNITY_INCLUDE_TESTS;ENABLE_LEGACY_INPUT_MANAGER</DefineConstants>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="${rel(testsDir, path.join(PKG, 'Tests/Editor'))}/**/*.cs" />
    <ProjectReference Include="../editor/EdenStudio.Editor.csproj" />
    <ProjectReference Include="../runtime/EdenStudio.Runtime.csproj" />
    <!-- Unity's test framework ships NUnit 3.5 (com.unity.ext.nunit) -->
    <PackageReference Include="NUnit" Version="3.5.0" NoWarn="NU1701" />
    <Reference Include="UnityEngine"><HintPath>${refs.engine}</HintPath><Private>false</Private></Reference>
    <Reference Include="UnityEditor"><HintPath>${refs.editor}</HintPath><Private>false</Private></Reference>
  </ItemGroup>
</Project>
`,
    );
    if (run('dotnet', ['build', '-nologo', '-v', 'q', path.join(editorDir, 'EdenStudio.Editor.csproj')]) !== 0) failures.push('the Unity package does not compile against Unity reference assemblies');
    else if (run('dotnet', ['build', '-nologo', '-v', 'q', path.join(testsDir, 'EdenStudio.Editor.Tests.csproj')]) !== 0) failures.push('the package EditMode tests do not compile');
    else console.log('Runtime, Editor and EditMode test assemblies compile against UnityEngine/UnityEditor reference assemblies.');
  }
  checkPackageLayout();
}

async function unityReferences() {
  const dir = path.join(WORK, 'refs', `${SDK_ID}.${SDK_VERSION}`);
  const engine = path.join(dir, 'UnityEngine.dll');
  const editor = path.join(dir, 'UnityEditor.dll');
  if (fs.existsSync(engine) && fs.existsSync(editor)) return { engine, editor };
  fs.mkdirSync(dir, { recursive: true });
  const url = `https://api.nuget.org/v3-flatcontainer/${SDK_ID}/${SDK_VERSION}/${SDK_ID}.${SDK_VERSION}.nupkg`;
  console.log(`Downloading ${url}`);
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { unzipSync } = await import('fflate');
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()), { filter: (f) => f.name === 'lib/UnityEngine.dll' || f.name === 'lib/UnityEditor.dll' });
    fs.writeFileSync(engine, files['lib/UnityEngine.dll']);
    fs.writeFileSync(editor, files['lib/UnityEditor.dll']);
    return { engine, editor };
  } catch (e) {
    console.error(`Could not download Unity reference assemblies: ${e.message}`);
    return null;
  }
}

/** Every asset in a Unity package needs a .meta file with a stable GUID, and asmdefs must reference each other by name. */
function checkPackageLayout() {
  const missing = [];
  const walk = (d) => {
    for (const name of fs.readdirSync(d)) {
      if (name.endsWith('.meta') || name.startsWith('.') || name.endsWith('~')) continue;
      const p = path.join(d, name);
      if (!fs.existsSync(`${p}.meta`)) missing.push(path.relative(PKG, p));
      if (fs.statSync(p).isDirectory()) walk(p);
    }
  };
  walk(PKG);
  // Unity can only attach (and reload) components whose class name matches the file name
  const badNames = [];
  // `GetComponent<T>() ?? AddComponent<T>()` never adds in the editor (found by the first unity:verify run)
  const fakeNull = [];
  // calls that return a UnityEngine.Object, followed by ?? or ?. (which bypass Unity's overloaded == null)
  const UNITY_NULL_TRAP = /\b(GetComponent\w*|AddComponent|Shader\.Find|FindObjectOfType|FindObjectsOfType|Resources\.Load|LoadAssetAtPath|Instantiate)\s*(<[^>()]*>)?\s*\([^()]*(\([^()]*\))?[^()]*\)\s*(\?\?|\?\.)/;
  const scan = (d) => {
    for (const name of fs.readdirSync(d)) {
      const p = path.join(d, name);
      if (fs.statSync(p).isDirectory()) scan(p);
      else if (name.endsWith('.cs')) {
        const src = fs.readFileSync(p, 'utf8');
        for (const m of src.matchAll(/class\s+(\w+)\s*:\s*(MonoBehaviour|EditorWindow|ScriptableObject)\b/g)) {
          if (`${m[1]}.cs` !== name) badNames.push(`${path.relative(PKG, p)} declares ${m[1]}`);
        }
        src.split('\n').forEach((line, i) => {
          if (/^\s*(\/\/|\*|\/\/\/)/.test(line)) return;
          if (UNITY_NULL_TRAP.test(line)) fakeNull.push(`${path.relative(PKG, p)}:${i + 1}`);
        });
      }
    }
  };
  scan(PKG);
  if (fakeNull.length) failures.push(`?? or ?. on a Unity object (a destroyed or missing one is a "fake null" only == sees; compare with != null instead): ${fakeNull.join(', ')}`);
  else console.log('No ?? or ?. on Unity objects.');
  if (badNames.length) failures.push(`components must live in a file of the same name: ${badNames.join(', ')}`);
  else console.log('Every component class lives in a file of the same name.');
  if (missing.length) failures.push(`missing .meta files (run npm run unity:meta): ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ' …' : ''}`);
  else console.log('Every package file has a .meta file.');
}

// ---------------------------------------------------------------- summary

console.log('');
if (failures.length) {
  console.error('Unity bridge check FAILED:');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('Unity bridge check passed.');
