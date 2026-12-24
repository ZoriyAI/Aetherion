// Limited operations console for the published ZIP. There is no game protocol here.
import { createServer } from 'node:http';
import { BlockList } from 'node:net';
import { networkInterfaces } from 'node:os';
import { readFile, mkdir, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [home, sampleRoot, nic] = process.argv.slice(2);
const ipv4 = networkInterfaces()[nic]?.filter(row => row.family === 'IPv4' && !row.internal);
if (ipv4?.length !== 1) throw Error('Select a single active home Wi-Fi IPv4 interface');
const [{ address, cidr }] = ipv4;
const prefix = Number(cidr?.split('/')[1]);
const local = new BlockList();
local.addSubnet('10.0.0.0', 8);
local.addSubnet('172.16.0.0', 12);
local.addSubnet('192.168.0.0', 16);
if (!local.check(address) || !Number.isInteger(prefix) || prefix < 16 || prefix > 30) throw Error('Home IPv4 subnet required');
const peers = new BlockList();
peers.addSubnet(address, prefix);
const host = address + ':4399';
const origin = 'http://' + host;
const exec = promisify(execFile);
const bundled = fileURLToPath(new URL('.', import.meta.url));
const artwork = fileURLToPath(new URL('../../../web/', import.meta.url));
const assets = new Map();
for (const [path, file, mime] of [
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
  ['/launch.css', 'launch.css', 'text/css'],
  ['/s4.css', join(artwork, 's4.css'), 'text/css'],
  ...['iphone','pc'].map(size => {
    const file = 'assets/s4/05-' + size + '.png';
    return ['/' + file, join(artwork, file), 'image/png'];
  }),
]) {
  assets.set(path, { mime, bytes: await readFile(file.startsWith('/') ? file : join(bundled, file)) });
}

// Two isolated synthetic fixtures. The browser cannot supply a file, command, recipe or campaign ID.
const samples = ['lantern','baton'];
async function project(item, actor, locale, create = false) {
  const args = ['bin/server-app', 'data/catalog-v2.sqlite', join(sampleRoot, item), 'preview', actor, locale];
  if (create) args.push('examples/' + item + '.json');
  const { stdout } = await exec('/bin/bash', args, {
    cwd: home, timeout: 20000, maxBuffer: 131072, env: {
      PATH: process.env.PATH, HOME: process.env.HOME, LANG: 'C.UTF-8', JAVA_OPTS: '-Xmx192m',
    },
  });
  const text = stdout.trim();
  if (!text || text.includes('\n')) throw Error('Unexpected console response');
  return text;
}
for (const sample of samples) {
  const dir = join(sampleRoot, sample);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const exists = await stat(join(dir, 'campaigns.sqlite')).catch(e => {
    if (e.code !== 'ENOENT') throw e;
  });
  await project(sample, 'p1', 'RU', !exists);
  await project(sample, 'p2', 'EN');
}

let active = false;
const server = createServer({ requestTimeout: 5000, headersTimeout: 5000, maxHeaderSize: 8192 }, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  function reply(status, body='', mime='text/plain; charset=utf-8') {
    res.writeHead(status, { 'Content-Type': mime });
    res.end(body);
  }
  if (req.headers.host !== host || !peers.check(req.socket.remoteAddress) ||
      (req.headers.origin && req.headers.origin !== origin)) return reply(403);
  if (req.method === 'GET') {
    if (req.url === '/health') return reply(200, JSON.stringify({version:'v2.0.0-dev.2', mode:'item-preview'}), 'application/json');
    const file = assets.get(req.url);
    return file ? reply(200, file.bytes, file.mime) : reply(404);
  }
  if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-preview'] !== '1') return reply(403);
  const match = /^\/open\/(lantern|baton)\/(p1|p2)\/(RU|EN)$/.exec(req.url);
  if (!match || req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0) return reply(400);
  if (active) return reply(429);
  active = true;
  try { reply(200, await project(match[1], match[2], match[3])); }
  catch { reply(503); }
  finally { active = false; }
});
server.maxConnections = 16;
server.listen(4399, address, () => console.log('Aetherion Pilot 2 dev.2 · ' + origin));
