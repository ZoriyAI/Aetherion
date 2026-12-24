// Wi-Fi item entry. Only the Kotlin runtime projects item state.
import { jvmEnvironment, permittedPeer } from './boundary.mjs';
import { ItemAccess, RequestError, browserCookie, freshSeat } from './access.mjs';
import { createServer } from 'node:http';
import { BlockList } from 'node:net';
import { networkInterfaces } from 'node:os';
import { readFile, mkdir, readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [home, sampleRoot, nic, checksum] = process.argv.slice(2);
const release = 'v2.0.0-dev.3';
if (!/^[a-f0-9]{64}$/.test(checksum)) throw Error('Expected verified operator distribution');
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
const port = Number(process.env.AETHERION_PREVIEW_PORT || 18080);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid operator port');
const host = address + ':' + port;
const origin = 'http://' + host;
const exec = promisify(execFile);
const bundled = fileURLToPath(new URL('.',import.meta.url));
const assets = new Map();
for (const [path, file, mime] of [
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
  ['/view.js', 'view.js', 'text/javascript; charset=utf-8'],
  ['/launch.css', 'launch.css', 'text/css'],
  ['/messages.json', 'messages.json', 'application/json'],
]) assets.set(path, {mime,bytes:await readFile(join(bundled,file))});
assets.set('/join',assets.get('/'));
for (const file of await readdir(join(bundled,'art'))) {
  if (!/^[a-z0-9-]+\.(png|woff2)$/.test(file)) continue;
  assets.set('/art/'+file,{mime:file.endsWith('.png')?'image/png':'font/woff2',bytes:await readFile(join(bundled,'art',file))});
}
await mkdir(sampleRoot,{recursive:true,mode:0o700});
const service = new ItemAccess(sampleRoot,async (dir,role,item) => {
  const args=['bin/server-app','--wifi-view','data/catalog-v2.sqlite',dir,role];
  if (item) args.push(join(bundled,'examples',item+'.json'));
  const { stdout }=await exec('/bin/bash',args,{
    cwd:home,timeout:20000,maxBuffer:131072,env:jvmEnvironment(process.env),
  });
  return JSON.parse(stdout);
});
const server = createServer({ requestTimeout: 5000, headersTimeout: 5000, maxHeaderSize: 8192 }, async (req, res) => {
  res.setHeader('Cache-Control', req.url.startsWith('/art/') ? 'private, max-age=3600' : 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  function reply(status, body='', mime='text/plain; charset=utf-8') {
    res.writeHead(status, { 'Content-Type': mime });
    res.end(body);
  }
  if (req.headers.host !== host || !permittedPeer(req.socket.remoteAddress, peers) ||
      (req.headers.origin && req.headers.origin !== origin)) return reply(403);
  if (req.method === 'GET') {
    if (req.url === '/health') return reply(200, JSON.stringify({version:release, mode:'item-preview'}), 'application/json');
    if ((req.url === '/' || req.url === '/join') && !browserCookie(req.headers.cookie)) {
      res.setHeader('Set-Cookie',freshSeat());
    }
    const file = assets.get(req.url);
    return file ? reply(200, file.bytes, file.mime) : reply(404);
  }
  if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-preview'] !== '1') return reply(403);
  const match = /^\/api\/(list|create|watch|show|hide|inspect)$/.exec(req.url);
  const length = Number(req.headers['content-length']);
  if (!match || req.headers['transfer-encoding'] || !Number.isInteger(length) || length < 1 || length>1024 ||
      req.headers['content-type']!=='application/json') return reply(400);
  try {
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const result=await service.request(browserCookie(req.headers.cookie),match[1],input);
    reply(200,JSON.stringify(result),'application/json');
  } catch(e) {
    reply(e instanceof RequestError ? e.status : e instanceof SyntaxError ? 400 : 503);
  }
});
server.maxConnections=16;
server.listen(port,address,()=>console.log('Aetherion Pilot 2 · '+release+' · '+origin+'/'));
