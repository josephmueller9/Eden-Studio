/**
 * Export a complete, self-contained Unity project (zip) that opens without Eden Studio. The layout is
 * defined once in `@eden/core` (`unityProjectFiles`), so `npm run unity:verify` writes exactly the same
 * project to disk. The bridge package files are bundled into the studio at build time from
 * `unity/com.edenstudio.bridge` in the repository.
 */
import { zipSync, strToU8 } from 'fflate';
import { unityProjectFiles, type BuildManifest, type EdenProject } from '@eden/core';
import { buildPortableFile } from './projectFiles';

export { UNITY_EDITOR_VERSION, mapFileName } from '@eden/core';

const PACKAGE_DIR = 'unity/com.edenstudio.bridge/';
const packageFiles = import.meta.glob('../../../../unity/com.edenstudio.bridge/**/*', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;

export interface UnityExportResult {
  zip: Uint8Array;
  fileName: string;
  manifests: BuildManifest[];
  packageFiles: number;
}

export async function exportUnityProject(project: EdenProject): Promise<UnityExportResult> {
  const pkg: Record<string, string> = {};
  for (const [path, load] of Object.entries(packageFiles)) {
    const rel = path.split(PACKAGE_DIR)[1];
    if (rel) pkg[rel] = await load();
  }
  if (Object.keys(pkg).length === 0) throw new Error('This build of Eden Studio does not include the Unity bridge package.');
  const out = unityProjectFiles({ project, portableJson: await buildPortableFile(project), packageFiles: pkg });
  const files: Record<string, Uint8Array> = {};
  for (const [path, text] of Object.entries(out.files)) files[`${out.root}/${path}`] = strToU8(text);
  const zip = zipSync(files, { level: 6 });
  return { zip, fileName: `${out.root}.zip`, manifests: out.manifests, packageFiles: out.packageFileCount };
}
