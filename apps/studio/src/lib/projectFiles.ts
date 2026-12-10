/** Portable project files (.eden.json): export with embedded assets, import into this device. */
import { createId, exportPortable, importPortable, type EdenProject } from '@eden/core';
import { db } from './db';
import { saveProjectDocument } from './store';

export async function buildPortableFile(project: EdenProject): Promise<string> {
  const assets = new Map<string, Uint8Array>();
  for (const a of await db.listAssets(project.id)) assets.set(a.id, new Uint8Array(a.bytes));
  return JSON.stringify(exportPortable(project, assets), null, 1);
}

export interface ImportedProjectResult {
  project: EdenProject;
  renamed: boolean;
}

/**
 * Store a portable file as a project. When a project with the same id already exists the import
 * becomes a separate copy (new id) so nothing is silently overwritten.
 */
export async function importProjectFile(text: string): Promise<ImportedProjectResult> {
  const { project, assets } = importPortable(text);
  let renamed = false;
  let doc = project;
  if (await db.getProject(project.id)) {
    renamed = true;
    doc = { ...project, id: createId('prj'), name: `${project.name} (imported copy)` };
  }
  for (const [id, a] of assets) {
    const bytes = a.bytes.slice().buffer as ArrayBuffer;
    await db.putAsset({ id, projectId: doc.id, name: a.name, mime: a.mime, bytes });
  }
  await saveProjectDocument(doc);
  return { project: doc, renamed };
}
