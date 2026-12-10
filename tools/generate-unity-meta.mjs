#!/usr/bin/env node
// Writes the .meta files Unity needs for every file and folder of the Eden Studio Bridge package.
// GUIDs are derived from the package-relative path, so they never change between machines or runs:
// generated scenes keep their references to the package's scripts and shaders. Existing .meta files are
// kept as they are; .meta files whose asset no longer exists are removed.
// Do not rename component scripts (Runtime/Unity/*.cs): their GUIDs (and scene references) would change.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG = path.join(ROOT, 'unity/com.edenstudio.bridge');
const PKG_NAME = 'com.edenstudio.bridge';

const guid = (rel) => createHash('md5').update(`${PKG_NAME}/${rel}`).digest('hex');

const common = '  userData: \n  assetBundleName: \n  assetBundleVariant: \n';

function metaFor(rel, isDir) {
  const head = `fileFormatVersion: 2\nguid: ${guid(rel)}\n`;
  if (isDir) return `${head}folderAsset: yes\nDefaultImporter:\n  externalObjects: {}\n${common}`;
  const ext = path.extname(rel).toLowerCase();
  switch (ext) {
    case '.cs':
      return `${head}MonoImporter:\n  externalObjects: {}\n  serializedVersion: 2\n  defaultReferences: []\n  executionOrder: 0\n  icon: {instanceID: 0}\n${common}`;
    case '.asmdef':
      return `${head}AssemblyDefinitionImporter:\n  externalObjects: {}\n${common}`;
    case '.shader':
      return `${head}ShaderImporter:\n  externalObjects: {}\n  defaultTextures: []\n  nonModifiableTextures: []\n${common}`;
    case '.json':
    case '.md':
    case '.txt':
      return `${head}TextScriptImporter:\n  externalObjects: {}\n${common}`;
    default:
      return `${head}DefaultImporter:\n  externalObjects: {}\n${common}`;
  }
}

// Unity ignores hidden files and folders ending in "~"; they get no .meta
const ignored = (name) => name.startsWith('.') || name.endsWith('~') || name === 'bin' || name === 'obj';

let created = 0;
let removed = 0;
function walk(dir) {
  for (const name of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, name);
    if (name.endsWith('.meta')) {
      if (!fs.existsSync(p.slice(0, -5))) {
        fs.rmSync(p);
        removed++;
      }
      continue;
    }
    if (ignored(name)) continue;
    const rel = path.relative(PKG, p).split(path.sep).join('/');
    const isDir = fs.statSync(p).isDirectory();
    if (!fs.existsSync(`${p}.meta`)) {
      fs.writeFileSync(`${p}.meta`, metaFor(rel, isDir));
      created++;
    }
    if (isDir) walk(p);
  }
}
walk(PKG);
console.log(`Unity .meta files: ${created} created, ${removed} stale removed.`);
