import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importPortable, isExportedPackageFile, mapFileName, safeFileName, unityProjectFiles, UNITY_PACKAGE_MANIFEST } from '../src/index.js';
import { ROOT } from './helpers.js';

const PKG = join(ROOT, 'unity/com.edenstudio.bridge');

function packageFiles(): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else out[relative(PKG, full).split('\\').join('/')] = readFileSync(full, 'utf8');
    }
  };
  walk(PKG);
  return out;
}

/** The Unity project layout shared by the studio's "Download Unity project" and `npm run unity:verify`. */
describe('Unity project layout', () => {
  const text = readFileSync(join(ROOT, 'examples/projects/moba-example.eden.json'), 'utf8');
  const { project } = importPortable(text);
  const all = packageFiles();
  const out = unityProjectFiles({ project, portableJson: text, packageFiles: all, now: new Date('2026-01-01T00:00:00Z') });

  it('names files like the Unity bridge (EdenUnity.SafeFileName / MapFileBase)', () => {
    expect(safeFileName('MOBA example')).toBe('moba-example');
    expect(safeFileName('  Héroes  of Eden!! ')).toBe('h-roes-of-eden');
    expect(safeFileName('a -b')).toBe('a--b');
    expect(safeFileName('***')).toBe('project');
    const m = project.maps[0];
    expect(mapFileName(project, m.id)).toBe(`${safeFileName(m.name)}-${m.id.slice(-6)}`);
    expect(mapFileName({ maps: [{ ...m, name: '' }] }, m.id)).toBe(`${safeFileName(m.id)}-${m.id.slice(-6)}`);
  });

  it('embeds the whole bridge package except hidden, ~ and build-output folders', () => {
    const expected = Object.keys(all).filter((p) => !p.split('/').some((s) => s.startsWith('.') || s.endsWith('~') || s === 'bin' || s === 'obj'));
    expect(expected.length).toBeGreaterThan(50);
    expect(out.packageFileCount).toBe(expected.length);
    const embedded = Object.keys(out.files).filter((p) => p.startsWith('Packages/com.edenstudio.bridge/')).map((p) => p.slice('Packages/com.edenstudio.bridge/'.length));
    expect(embedded.sort()).toEqual(expected.sort());
    expect(embedded.some((p) => p.startsWith('Tests/Editor/'))).toBe(true);
    expect(embedded.filter((p) => !p.endsWith('.meta') && !embedded.includes(`${p}.meta`))).toEqual([]);
    expect(isExportedPackageFile('Tests~/x.cs')).toBe(false);
    expect(isExportedPackageFile('Runtime/.DS_Store')).toBe(false);
    expect(isExportedPackageFile('Runtime/Core/Navigation.cs')).toBe(true);
  });

  it('writes data, autogenerate list, package manifest and editor version', () => {
    expect(out.root).toBe('moba-example-Unity');
    const base = mapFileName(project, project.maps[0].id);
    const manifest = JSON.parse(out.files[`Assets/EdenStudio/Data/${base}.eden-build.json`]);
    expect(manifest.format).toBe('eden-build');
    expect(manifest.generatedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(out.files['Assets/EdenStudio/Data/moba-example.eden.json']).toBe(text);
    const auto = JSON.parse(out.files['Assets/EdenStudio/Data/eden-autogenerate.json']);
    expect(auto).toMatchObject({ format: 'eden-autogenerate', version: 1, projectId: project.id });
    expect(auto.scenes).toEqual([{ manifest: `Assets/EdenStudio/Data/${base}.eden-build.json`, scene: `Assets/EdenStudio/Scenes/${base}.unity`, mapName: project.maps[0].name, contentHash: manifest.contentHash }]);
    expect(JSON.parse(out.files['Packages/manifest.json'])).toEqual(UNITY_PACKAGE_MANIFEST);
    expect(out.files['ProjectSettings/ProjectVersion.txt']).toMatch(/^m_EditorVersion: 2022\.3\.\d+f\d+\n$/);
    expect(out.files['README.txt']).toContain('Generate Scenes From Data');
  });

  it('refuses to build a project without the bridge package', () => {
    expect(() => unityProjectFiles({ project, portableJson: text, packageFiles: {} })).toThrow(/bridge package/);
  });
});
