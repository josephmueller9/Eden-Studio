/**
 * Layout of a self-contained Unity project generated from an Eden Studio project. Used by the studio's
 * "Download Unity project" (zipped in the browser) and by `tools/unity-verify.mjs` (written to disk), so
 * both produce exactly the same project:
 *
 *   <name>-Unity/
 *     Assets/EdenStudio/Data/<map>.eden-build.json   build manifest per map (TextAsset)
 *     Assets/EdenStudio/Data/<name>.eden.json        the project document (portable source data)
 *     Assets/EdenStudio/Data/eden-autogenerate.json  tells the bridge which scenes to generate
 *     Packages/manifest.json                         built-in modules + Unity's test framework
 *     Packages/com.edenstudio.bridge/...             the Eden Unity bridge, embedded
 *     ProjectSettings/ProjectVersion.txt
 *     README.txt
 *
 * On first open, the bridge's editor script generates one scene per map (idempotently), so the project
 * is playable straight away.
 */
import type { EdenProject } from './schema.js';
import { buildManifest, type BuildManifest } from './build.js';

export const UNITY_EDITOR_VERSION = '2022.3.62f3';
export const UNITY_BRIDGE_PACKAGE = 'com.edenstudio.bridge';

/**
 * Unity built-in modules the bridge needs (they ship with the editor), plus Unity's test framework so the
 * bridge's EditMode tests show up in the Test Runner ("testables").
 */
export const UNITY_PACKAGE_MANIFEST = {
  dependencies: {
    'com.unity.test-framework': '1.1.33',
    'com.unity.modules.ai': '1.0.0',
    'com.unity.modules.physics': '1.0.0',
    'com.unity.modules.imgui': '1.0.0',
    'com.unity.modules.jsonserialize': '1.0.0',
    'com.unity.modules.unitywebrequest': '1.0.0',
    'com.unity.modules.ui': '1.0.0',
    'com.unity.modules.uielements': '1.0.0',
    'com.unity.modules.animation': '1.0.0',
    'com.unity.modules.audio': '1.0.0',
    'com.unity.modules.particlesystem': '1.0.0',
  },
  testables: [UNITY_BRIDGE_PACKAGE],
};

/** File-name-safe version of a name; identical to EdenUnity.SafeFileName in the Unity bridge. */
export function safeFileName(name: string): string {
  return name.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'project';
}

/** Base file name for a map's manifest and scene; identical to EdenUnity.MapFileBase in the Unity bridge. */
export function mapFileName(project: Pick<EdenProject, 'maps'>, mapId: string): string {
  const m = project.maps.find((x) => x.id === mapId);
  return `${safeFileName(m?.name || mapId)}-${mapId.slice(-6)}`;
}

/** Package files that belong in an exported project (no build output, no hidden or `~` folders). */
export function isExportedPackageFile(relPath: string): boolean {
  const parts = relPath.split('/');
  return parts.length > 0 && parts.every((p) => p.length > 0 && !p.startsWith('.') && !p.endsWith('~') && p !== 'bin' && p !== 'obj');
}

export interface UnityProjectInput {
  project: EdenProject;
  /** The portable project file (`eden-studio/portable`), stored with the data. */
  portableJson: string;
  /** Bridge package files: path relative to the package folder → text content. */
  packageFiles: Record<string, string>;
  now?: Date;
}

export interface UnityProjectFiles {
  /** Folder name the project is placed in. */
  root: string;
  /** Path relative to `root` → text content. */
  files: Record<string, string>;
  manifests: BuildManifest[];
  scenes: { manifest: string; scene: string; mapName: string; contentHash: string }[];
  packageFileCount: number;
}

export function unityProjectFiles(input: UnityProjectInput): UnityProjectFiles {
  const { project } = input;
  const files: Record<string, string> = {};
  let packageFileCount = 0;
  for (const [rel, text] of Object.entries(input.packageFiles)) {
    if (!isExportedPackageFile(rel)) continue;
    files[`Packages/${UNITY_BRIDGE_PACKAGE}/${rel}`] = text;
    packageFileCount++;
  }
  if (packageFileCount === 0) throw new Error('The Unity bridge package files are missing.');

  const manifests: BuildManifest[] = [];
  const scenes: UnityProjectFiles['scenes'] = [];
  for (const m of project.maps) {
    const manifest = buildManifest(project, m.id, input.now ? { now: input.now } : undefined);
    manifests.push(manifest);
    const base = mapFileName(project, m.id);
    files[`Assets/EdenStudio/Data/${base}.eden-build.json`] = JSON.stringify(manifest, null, 1);
    scenes.push({ manifest: `Assets/EdenStudio/Data/${base}.eden-build.json`, scene: `Assets/EdenStudio/Scenes/${base}.unity`, mapName: m.name, contentHash: manifest.contentHash });
  }
  files[`Assets/EdenStudio/Data/${safeFileName(project.name)}.eden.json`] = input.portableJson;
  files['Assets/EdenStudio/Data/eden-autogenerate.json'] = JSON.stringify({ format: 'eden-autogenerate', version: 1, projectId: project.id, projectName: project.name, scenes }, null, 1);
  files['Packages/manifest.json'] = JSON.stringify(UNITY_PACKAGE_MANIFEST, null, 2);
  files['ProjectSettings/ProjectVersion.txt'] = `m_EditorVersion: ${UNITY_EDITOR_VERSION}\n`;
  files['README.txt'] = [
    `${project.name} — Unity project generated by Eden Studio`,
    '',
    '1. Open this folder with Unity Hub ("Add project from disk"). Unity 2022.3 LTS or Unity 6 with the',
    '   Built-in Render Pipeline. If Unity Hub offers another installed version, accept it.',
    '2. On first open, Eden Studio generates one scene per map under Assets/EdenStudio/Scenes.',
    '   (Menu: Eden Studio > Generate Scenes From Data regenerates them at any time.)',
    '3. Open a scene and press Play. Click (or right-click, as configured) on the ground to move.',
    '',
    'Regenerating updates generated objects in place, keyed by stable ids. Objects you add yourself are',
    'never touched; generated objects you moved keep your position. See Packages/com.edenstudio.bridge/README.md.',
    '',
    `Project revision ${project.revision}. Maps: ${project.maps.map((m) => m.name).join(', ') || 'none'}.`,
  ].join('\n');
  return { root: `${safeFileName(project.name)}-Unity`, files, manifests, scenes, packageFileCount };
}
