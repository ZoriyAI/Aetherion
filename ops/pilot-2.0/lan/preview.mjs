// Home Wi-Fi preview. Kotlin owns the projections for the selected mode.
import { openTable } from './table-access.mjs';
import { CampaignAccess, campaignBody, campaignRuntime } from './campaign-access.mjs';
import { jvmEnvironment, permittedPeer } from './boundary.mjs';
import { ItemAccess, RequestError, browserCookie, freshSeat } from './access.mjs';
import { createServer } from 'node:http';
import { BlockList } from 'node:net';
import { networkInterfaces } from 'node:os';
import { readFile, mkdir, readdir, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [home, sampleRoot, nic, checksum] = process.argv.slice(2);
const release = process.env.AETHERION_RELEASE || 'v2.0.0-dev.19.1';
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
const localClient = join(bundled,'browser');
const client = await stat(localClient).then(stat => stat.isDirectory(), error => {
  if (error.code !== 'ENOENT') throw error;
  return false;
}) ? localClient : join(bundled,'../../../pilot-v2/mobile-shell/src/browser');
const assets = new Map();
const tableFile = process.env.AETHERION_TABLE_FILE;
const campaignMode = process.env.AETHERION_CAMPAIGN === '1';
if (campaignMode && tableFile) throw Error('Campaign and table-passage modes cannot be combined');
const campaign = campaignMode ? new CampaignAccess(sampleRoot, await campaignRuntime(home, sampleRoot)) : null;
if (campaign) {
  assets.set('/art/sealed-handoff.jpg', {
    mime:'image/jpeg', bytes:await readFile(join(bundled,'art','sealed-handoff.jpg')),
  });
  const modules = [
    ...(await readdir(client)).filter(name => /^campaign(?:-[a-z]+)*\.mjs$/.test(name)),
    'hero-guide.mjs', 'hero-feature-names.mjs',
  ];
  for (const [name, mime] of [['campaign.html', 'text/html; charset=utf-8'],
    ['campaign.css', 'text/css; charset=utf-8'], ...modules.map(name => [name, 'text/javascript; charset=utf-8'])]) {
    assets.set(name === 'campaign.html' ? '/campaign' : '/client/' + name,
      { mime, bytes: await readFile(join(client, name)) });
  }
}
if (tableFile) {
  const layers = join(bundled,'../../../pilot-v2/docs/references/dev5-r2/clean-layers');
  for (const [name,file] of [['decision','10-mobile-reaction-decision'],['letter','12-mobile-reconnect-whisper']]) {
    assets.set('/art/'+name+'.jpg',{mime:'image/jpeg',bytes:await readFile(join(layers,file+'-clean.jpg'))});
  }
  for (const [file,mime] of [['table.js','text/javascript'],['table.css','text/css']]) {
    assets.set('/'+file,{mime,bytes:await readFile(join(bundled,file))});
  }
}
for (const name of ['window.mjs', 'guest.mjs', 'phone.css', 'scenes.mjs', 'skin.css']) {
  const mime = name.endsWith('.css') ? 'text/css' : 'text/javascript; charset=utf-8';
  assets.set('/client/'+name, {mime,bytes:await readFile(join(client,name))});
}
for (const [path, file, mime] of [
  ['/', tableFile ? 'table.html' : 'index.html', 'text/html; charset=utf-8'],
  ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
  ['/view.js', 'view.js', 'text/javascript; charset=utf-8'],
  ['/launch.css', 'launch.css', 'text/css'],
  ['/messages.json', 'messages.json', 'application/json'],
]) assets.set(path, {mime,bytes:await readFile(join(bundled,file))});
// Ship both languages with the document. No extra startup round trip over Wi-Fi.
const page = assets.get('/');
const dictionary = JSON.parse(assets.get('/messages.json').bytes.toString('utf8'));
const payload = JSON.stringify(dictionary).replaceAll('<', '\\u003c');
page.bytes = Buffer.from(page.bytes.toString('utf8').replace('__AETHERION_DICTIONARY__', () => payload));
assets.set('/join',page);
if (campaign) {
  assets.set('/', assets.get('/campaign'));
  assets.set('/join', assets.get('/campaign'));
}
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
const table = tableFile ? await openTable(sampleRoot,tableFile,async (dir,file,...op)=>{
  const args=['bin/server-app','--phone','data/catalog-v2.sqlite',dir,file,...op];
  const {stdout}=await exec('/bin/bash',args,{cwd:home,timeout:20000,maxBuffer:131072,env:jvmEnvironment(process.env)});
  return JSON.parse(stdout);
}) : null;
const listeners = new Set();
// Keep idle mobile connections bounded. A dropped stream reconnects and refreshes.
setInterval(() => {
  for (const res of listeners) if (!res.write(': awake\n\n')) res.end();
}, 20000).unref();
const server = createServer({ requestTimeout: 5000, headersTimeout: 5000, maxHeaderSize: 8192 }, async (req, res) => {
  res.setHeader('Cache-Control', req.url.startsWith('/art/') ? 'private, max-age=3600' : 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  function reply(status, body='', mime='text/plain; charset=utf-8') {
    if (campaign && req.url === '/api/campaign' && !body) {
      body = JSON.stringify({status, view:null});
      mime = 'application/json; charset=utf-8';
    }
    res.writeHead(status, { 'Content-Type': mime });
    res.end(body);
  }
  if (req.headers.host !== host || !permittedPeer(req.socket.remoteAddress, peers) ||
      (req.headers.origin && req.headers.origin !== origin)) return reply(403);
  if (req.method === 'GET') {
    if (req.url === '/changes' && !table && !campaign) {
      if (!browserCookie(req.headers.cookie) || req.headers.accept !== 'text/event-stream') return reply(403);
      if (listeners.size >= 8) return reply(204);
      res.writeHead(200, {'Content-Type':'text/event-stream', 'Cache-Control':'no-store'});
      res.write('retry: 2500\n\n');
      listeners.add(res);
      res.on('close', () => listeners.delete(res));
      return;
    }
    if (req.url === '/health') return reply(200, JSON.stringify({version:release, mode:campaign ? 'campaign-v5' : table ? 'table-passage' : 'item-preview'}), 'application/json');
    if ((req.url === '/' || req.url === '/join' || campaign && req.url === '/campaign') && !browserCookie(req.headers.cookie)) {
      res.setHeader('Set-Cookie',freshSeat());
    }
    const file = assets.get(req.url);
    return file ? reply(200, file.bytes, file.mime) : reply(404);
  }
  if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-preview'] !== '1') return reply(403);
  if (campaign) {
    if (req.url !== '/api/campaign') return reply(400);
    try {
      const result = await campaign.request(browserCookie(req.headers.cookie), await campaignBody(req));
      return reply(result.status, JSON.stringify(result), 'application/json; charset=utf-8');
    } catch (error) {
      const status = error instanceof RequestError ? error.status : 503;
      return reply(status, JSON.stringify({status, view:null}), 'application/json; charset=utf-8');
    }
  }
  const match = table ? /^\/api\/table\/(status|reveal|answer)$/.exec(req.url) : /^\/api\/(list|create|watch|show|hide|inspect)$/.exec(req.url);
  const length = Number(req.headers['content-length']);
  if (!match || req.headers['transfer-encoding'] || !Number.isInteger(length) || length < 1 || length>1024 ||
      req.headers['content-type']!=='application/json') return reply(400);
  try {
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const result=await (table ?? service).request(browserCookie(req.headers.cookie),match[1],input);
    reply(200,JSON.stringify(result),'application/json');
    if (match[1] === 'show' || match[1] === 'hide') {
      for (const stream of listeners) if (!stream.write('data: change\n\n')) stream.end();
    }
  } catch(e) {
    reply(e instanceof RequestError ? e.status : e instanceof SyntaxError ? 400 : 503);
  }
});
server.maxConnections=16;
server.listen(port,address,()=>console.log('Aetherion Pilot 2 · '+release+' · '+origin+'/'));
