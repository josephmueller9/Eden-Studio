#!/usr/bin/env node
/**
 * Publish the built studio (apps/studio/dist) to the repository's `gh-pages` branch, which GitHub Pages
 * serves at https://<owner>.github.io/<repo>/. The app is static and keeps projects on the device, so the
 * hosted copy needs no server; it installs to a phone home screen or a desktop like any web app.
 *
 *   npm run build && node tools/deploy-pages.mjs [--remote origin] [--dry-run]
 *
 * The branch holds only the built files and is replaced on every publish.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const remote = args.includes('--remote') ? args[args.indexOf('--remote') + 1] : 'origin';
const dryRun = args.includes('--dry-run');
const dist = path.join(root, 'apps/studio/dist');

if (!fs.existsSync(path.join(dist, 'index.html')) || !fs.existsSync(path.join(dist, 'sw.js'))) {
  console.error('apps/studio/dist is missing or incomplete: run `npm run build` first.');
  process.exit(1);
}

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const url = git(root, 'remote', 'get-url', remote);
const commit = git(root, 'rev-parse', '--short', 'HEAD');
const dirty = git(root, 'status', '--porcelain', '--', 'apps/studio', 'packages/core/src') !== '';

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'eden-pages-'));
let files = 0;
const copy = (from, to) => {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.name.endsWith('.map')) continue; // source maps are not needed by the hosted app
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(dst, { recursive: true });
      copy(src, dst);
    } else {
      fs.copyFileSync(src, dst);
      files++;
    }
  }
};
copy(dist, out);
fs.writeFileSync(path.join(out, '.nojekyll'), ''); // serve files as they are (no Jekyll processing)

git(out, 'init', '-q', '-b', 'gh-pages');
git(out, 'add', '-A');
git(out, '-c', 'user.name=Eden Studio', '-c', 'user.email=eden-studio@users.noreply.github.com', 'commit', '-q', '-m', `Publish studio from ${commit}${dirty ? ' (with uncommitted changes)' : ''}`);
console.log(`Prepared ${files} files from ${commit}${dirty ? ' (working tree has uncommitted changes)' : ''}.`);
if (dryRun) {
  console.log(`Dry run: not pushed. Files are in ${out}`);
} else {
  execFileSync('git', ['push', '-f', url, 'gh-pages:gh-pages'], { cwd: out, stdio: 'inherit' });
  fs.rmSync(out, { recursive: true, force: true });
  const m = /github\.com[/:]([^/]+)\/([^/.]+)/.exec(url);
  console.log(`Published. ${m ? `https://${m[1].toLowerCase()}.github.io/${m[2]}/` : ''}`);
}
