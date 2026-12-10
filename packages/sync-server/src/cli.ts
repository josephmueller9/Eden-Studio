#!/usr/bin/env node
/**
 * Start the Eden sync server.
 *
 *   node packages/sync-server/dist/cli.js [--port 8787] [--host 0.0.0.0] [--data .eden-data]
 *                                         [--static apps/studio/dist] [--token <token>]
 *
 * The access token comes from --token, the EDEN_TOKEN environment variable, or is generated once
 * and stored in <data>/token.txt. The server prints a one-tap connect link for each network
 * address so a phone on the same network can open the studio already connected.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import { generateToken, SERVER_VERSION, SyncServer } from './server.js';

function arg(name: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log('Usage: eden-sync [--port 8787] [--host 0.0.0.0] [--data .eden-data] [--static apps/studio/dist] [--token <token>]');
  process.exit(0);
}

const port = Number(arg('port', process.env.PORT ?? '8787'));
const host = arg('host', '0.0.0.0')!;
const dataDir = resolve(arg('data', process.env.EDEN_DATA ?? '.eden-data')!);
const staticDir = arg('static');
mkdirSync(dataDir, { recursive: true });
const tokenFile = join(dataDir, 'token.txt');
let token = arg('token') ?? process.env.EDEN_TOKEN;
if (!token) {
  if (existsSync(tokenFile)) token = readFileSync(tokenFile, 'utf8').trim();
  else {
    token = generateToken();
    writeFileSync(tokenFile, token + '\n', { mode: 0o600 });
  }
}

const server = new SyncServer({ dataDir, token, staticDir: staticDir ? resolve(staticDir) : undefined, log: (m) => console.log(`[eden-sync] ${m}`) });
const actual = await server.listen(port, host);

const addresses = ['localhost'];
if (host === '0.0.0.0' || host === '::') {
  for (const list of Object.values(networkInterfaces())) for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) addresses.push(a.address);
} else if (host !== '127.0.0.1') addresses.push(host);

console.log(`Eden sync server ${SERVER_VERSION} on port ${actual}`);
console.log(`Data folder: ${dataDir}`);
console.log(`Access token: ${token}`);
for (const a of addresses) {
  const base = `http://${a}:${actual}`;
  console.log(staticDir ? `  Studio: ${base}/#/connect/${encodeURIComponent(token)}` : `  API:    ${base}/api/health`);
}
console.log('Unity: open Window > Eden Studio in the Unity editor and enter the address and token above.');

const stop = () => void server.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
