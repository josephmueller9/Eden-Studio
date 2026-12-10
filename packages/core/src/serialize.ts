/**
 * Portable project files and schema migrations.
 *
 * A portable file (`*.eden.json`) contains the complete project document plus every binary
 * asset (base64), so a project can be backed up, moved between devices and restored without
 * Eden Studio's servers.
 */
import { PROJECT_SCHEMA, PROJECT_SCHEMA_VERSION, type EdenProject } from './schema.js';
import { defaultMatch } from './defaults.js';

export const PORTABLE_FORMAT = 'eden-studio/portable';
export const PORTABLE_FORMAT_VERSION = 1;

export interface PortableAsset {
  id: string;
  name: string;
  mime: string;
  dataBase64: string;
}

export interface PortableProjectFile {
  format: typeof PORTABLE_FORMAT;
  formatVersion: number;
  exportedAt: string;
  generator: string;
  project: EdenProject;
  assets: PortableAsset[];
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + '==';
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + '=';
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 6) / 8));
  const lookup = new Int16Array(256).fill(-1);
  for (let i = 0; i < B64.length; i++) lookup[B64.charCodeAt(i)] = i;
  let buffer = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < clean.length; i++) {
    buffer = (buffer << 6) | lookup[clean.charCodeAt(i)];
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buffer >> bits) & 255;
    }
  }
  return out.slice(0, o);
}

type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/**
 * Migrations from version N to N+1. Version 1 is the first public schema; future versions add
 * entries here. Migrations must be pure and must never drop developer data silently.
 */
export const MIGRATIONS: Record<number, Migration> = {
  // 2: match settings for team games; the defaults keep every older project behaving as before
  1: (raw) => ({ ...raw, schemaVersion: 2, match: defaultMatch() }),
};

export class ProjectFormatError extends Error {}

export function migrateProject(raw: unknown): EdenProject {
  if (!raw || typeof raw !== 'object') throw new ProjectFormatError('This file does not contain an Eden Studio project.');
  let doc = { ...(raw as Record<string, unknown>) };
  if (doc.schema !== PROJECT_SCHEMA) throw new ProjectFormatError('This file does not contain an Eden Studio project.');
  let version = typeof doc.schemaVersion === 'number' ? doc.schemaVersion : 0;
  if (version > PROJECT_SCHEMA_VERSION) {
    throw new ProjectFormatError(
      `This project was saved by a newer Eden Studio (schema ${version}). Update Eden Studio to open it; your file has not been changed.`,
    );
  }
  while (version < PROJECT_SCHEMA_VERSION) {
    const m = MIGRATIONS[version];
    if (!m) throw new ProjectFormatError(`No migration from schema version ${version}.`);
    doc = m(doc);
    version = doc.schemaVersion as number;
  }
  const p = doc as unknown as EdenProject;
  for (const key of ['maps', 'categories', 'templates', 'rules', 'modes', 'assets'] as const) {
    if (!Array.isArray(p[key])) throw new ProjectFormatError(`The project file is damaged: "${key}" is missing.`);
  }
  return p;
}

export function exportPortable(project: EdenProject, assets: Map<string, Uint8Array>, now = new Date()): PortableProjectFile {
  return {
    format: PORTABLE_FORMAT,
    formatVersion: PORTABLE_FORMAT_VERSION,
    exportedAt: now.toISOString(),
    generator: 'Eden Studio 0.1.0',
    project,
    assets: project.assets
      .filter((a) => assets.has(a.id))
      .map((a) => ({ id: a.id, name: a.name, mime: a.mime, dataBase64: bytesToBase64(assets.get(a.id)!) })),
  };
}

export function importPortable(json: string | unknown): { project: EdenProject; assets: Map<string, { mime: string; name: string; bytes: Uint8Array }> } {
  const raw = typeof json === 'string' ? JSON.parse(json) : json;
  if (!raw || typeof raw !== 'object') throw new ProjectFormatError('Not an Eden Studio file.');
  const r = raw as Partial<PortableProjectFile> & { schema?: string };
  // a bare project document is also accepted
  if (r.schema === PROJECT_SCHEMA) return { project: migrateProject(raw), assets: new Map() };
  if (r.format !== PORTABLE_FORMAT) throw new ProjectFormatError('Not an Eden Studio file.');
  if ((r.formatVersion ?? 0) > PORTABLE_FORMAT_VERSION) throw new ProjectFormatError('This file was written by a newer Eden Studio.');
  const project = migrateProject(r.project);
  const assets = new Map<string, { mime: string; name: string; bytes: Uint8Array }>();
  for (const a of r.assets ?? []) assets.set(a.id, { mime: a.mime, name: a.name, bytes: base64ToBytes(a.dataBase64) });
  return { project, assets };
}
