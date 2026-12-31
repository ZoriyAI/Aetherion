import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import { tmpdir, networkInterfaces } from 'node:os';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { request } from 'node:http';
import { promisify } from 'node:util';
import { http, unusedPort, startPreview, stopPreview } from './campaign-probe.mjs';

const interfaces = Object.entries(networkInterfaces());
const network = interfaces.find(([,rows]) => rows.filter(r => r.family === 'IPv4' && !r.internal).length === 1 &&
  rows.some(r => r.family === 'IPv4' && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(r.address)));

test('actual preview enforces campaign opt-in, HTTP boundary, exact stdin and response wrapper', {skip:!network}, async () => {
  const [nic, rows] = network, {address} = rows.find(r => r.family === 'IPv4');
  const root = await mkdtemp(join(tmpdir(), 'aetherion-campaign-http-'));
  const home = join(root, 'distribution'), samples = join(root, 'samples');
  await mkdir(join(home, 'bin'), {recursive:true, mode:0o700});
  await writeFile(join(home, 'bin', 'server-app'), [
    'cat > "$3/input"',
    'printf "%s" "${AETHERION_AI_KEY_FILE:-missing}" > "$3/key-file"',
    'printf "%s" "${AETHERION_AI_KEY-unset}" > "$3/raw-key"',
    'case "$(cat "$3/input")" in',
    'lost) /bin/sleep 0.15; printf "done" > "$3/committed"; printf \'{"status":200,"view":{"revision":1,"phase":"HANDOFF","seat":"p2"}}\\n\';;',
    '*WAIT_FOR_RECOVERY*) printf \'{"status":200,"view":{"revision":2,"phase":"PLAY","seat":"p1","canWaitForRecovery":true,"recoveryWait":{"minutes":30,"count":1}}}\\n\';;',
    'conflict) printf \'{"status":409,"view":null}\\n\';;',
    'invalid) printf \'{"status":400,"view":null}\\n\';;',
    'offline) printf \'{"status":503,"view":null}\\n\';;',
    '*) printf \'{"status":200,"view":{"revision":1,"phase":"HANDOFF","seat":"p2"}}\\n\';;', 'esac',
  ].join('\n'));
  const port = await unusedPort(address), origin = `http://${address}:${port}`;
  const entry = fileURLToPath(new URL('./preview.mjs', import.meta.url));
  const env = {...process.env, AETHERION_CAMPAIGN:'1', AETHERION_PREVIEW_PORT:String(port),
    AETHERION_AI_KEY_FILE:'/private/test-key.file', AETHERION_AI_KEY:'synthetic-key-must-not-pass'};
  delete env.AETHERION_TABLE_FILE;
  let child;
  try {
    child = await startPreview(process.execPath, [entry, home, samples, nic, '0'.repeat(64)], env, origin, join(root, 'server.log'));
    const page = await http(origin + '/campaign');
    assert.equal(page.status, 200);
    assert.equal((await http(origin + '/')).text, page.text);
    assert.match(page.headers['set-cookie'][0], /HttpOnly; SameSite=Lax/);
    assert.equal(page.headers['cache-control'], 'no-store');
    const cookie = page.headers['set-cookie'][0].split(';')[0];
    const headers = {'Origin':origin, 'X-Preview':'1', 'Content-Type':'application/json', Cookie:cookie};
    const send = (body, extra = {}) => http(origin + '/api/campaign', {method:'POST', body, headers:{...headers,...extra}});
    const raw = ' {"verb":"CREATE", "verb":"REJECT"} ';
    const response = await send(raw);
    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(response.text), {status:200,view:{revision:1,phase:'HANDOFF',seat:'p2'}});
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    const digest = createHash('sha256').update(cookie.split('=')[1]).digest('hex');
    const dir = join(samples, 'campaigns', digest);
    assert.equal(await readFile(join(dir, 'input'), 'utf8'), raw);
    assert.equal(await readFile(join(dir, 'key-file'), 'utf8'), env.AETHERION_AI_KEY_FILE);
    assert.equal(await readFile(join(dir, 'raw-key'), 'utf8'), 'unset');
    assert.ok(!response.text.includes(env.AETHERION_AI_KEY_FILE) && !response.text.includes(env.AETHERION_AI_KEY));
    // Kotlin owns strict command parsing; LAN must preserve the empty input and public recovery projection.
    const wait = JSON.stringify({operation:'wait-recovery-1',expected:1,seat:'p1',verb:'WAIT_FOR_RECOVERY',input:{}});
    const waiting = await send(wait);
    assert.equal(waiting.status, 200);
    assert.equal(await readFile(join(dir, 'input'), 'utf8'), wait);
    assert.deepEqual(JSON.parse(waiting.text), {status:200,view:{revision:2,phase:'PLAY',seat:'p1',
      canWaitForRecovery:true,recoveryWait:{minutes:30,count:1}}});
    const lost = request(origin + '/api/campaign', {method:'POST',headers:{...headers,'Content-Length':'4'}});
    const disconnected = new Promise(resolve => lost.on('error', error => resolve(error)));
    lost.end('lost');
    for (let i = 0; i < 100 && await readFile(join(dir, 'input'), 'utf8') !== 'lost'; i++) {
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.equal(await readFile(join(dir, 'input'), 'utf8'), 'lost');
    lost.destroy(new Error('deliberately lost test response'));
    await disconnected;
    await send('{}');
    assert.equal(await readFile(join(dir, 'committed'), 'utf8'), 'done', 'HTTP loss must not cancel the accepted child');
    const reload = await http(origin + '/campaign', {headers:{Cookie:cookie}});
    assert.equal(reload.headers['set-cookie'], undefined, 'reload must preserve the existing cookie');
    await stopPreview(child);
    child = await startPreview(process.execPath, [entry, home, samples, nic, '0'.repeat(64)], env, origin, join(root, 'server.log'));
    assert.equal((await http(origin + '/', {headers:{Cookie:cookie}})).headers['set-cookie'], undefined);
    assert.equal((await send('{}')).status, 200);
    assert.deepEqual(await readdir(join(samples, 'campaigns')), [digest]);
    for (const [body,status] of [['invalid',400],['conflict',409],['offline',503]]) {
      const result = await send(body);
      assert.equal(result.status, status);
      assert.deepEqual(JSON.parse(result.text), {status,view:null});
    }
    for (const extra of [{Host:'untrusted.invalid'}, {Origin:'http://untrusted.invalid'},
      {'X-Preview':'0'}, {Cookie:''}, {Cookie:cookie + '; ' + cookie}]) {
      assert.equal((await send('{}', extra)).status, 403);
    }
    assert.equal((await http(origin + '/api/campaign', {method:'POST',body:'{}',localAddress:'127.0.0.1',
      headers:{...headers,'X-Forwarded-For':address}})).status,403);
    assert.equal((await send('{}', {'X-Forwarded-For':'203.0.113.9'})).status,200);
    assert.equal((await http(origin + '/api/campaign', {method:'POST',body:'{}',headers:{Cookie:cookie}})).status,403);
    for (const extra of [{'Content-Type':'text/plain'}, {'Content-Encoding':'gzip'}]) {
      assert.equal((await send('{}', extra)).status, 400);
    }
    assert.equal((await send('x'.repeat(65537))).status, 400);
    const second = await http(origin + '/campaign');
    await send('{}', {Cookie:second.headers['set-cookie'][0].split(';')[0]});
    assert.equal((await readdir(join(samples, 'campaigns'))).length, 2);
    assert.equal((await http(origin + '/changes')).status, 404);
    assert.equal((await http(origin + '/api/campaign')).status, 404);
  } finally { await stopPreview(child); }
  const logs=await readFile(join(root,'server.log'),'utf8');
  const events=logs.split('\n').filter(line=>/^(INFO|WARN|ERROR) OPERATOR /.test(line))
    .map(line=>({...JSON.parse(line.slice(line.indexOf('{'))),level:line.split(' ')[0]}));
  assert.ok(events.some(row=>row.stage==='HTTP' && row.cause==='CANCELLED' && row.level==='INFO'));
  for(const [status,level] of [[200,'INFO'],[400,'WARN'],[403,'WARN'],[409,'WARN'],[503,'ERROR']])
    assert.ok(events.some(row=>row.stage==='HTTP' && row.status===status && row.level===level),'missing HTTP '+status);
  assert.ok(events.some(row=>row.stage==='PROCESS' && row.cause==='JVM_503'));
  for(const secret of ['{\"verb\":\"CREATE\"',env.AETHERION_AI_KEY,env.AETHERION_AI_KEY_FILE])assert.ok(!logs.includes(secret));
  const incompatible = {...env,AETHERION_TABLE_FILE:'operator-table.json'};
  await assert.rejects(promisify(execFile)(process.execPath, [entry, home, samples, nic, '0'.repeat(64)], {env:incompatible}),
    error => /cannot be combined/.test(error.stderr));
  const disabled = {...env, AETHERION_CAMPAIGN:'0'};
  try {
    child = await startPreview(process.execPath, [entry, home, samples, nic, '0'.repeat(64)], disabled, origin, join(root, 'server.log'));
    assert.equal((await http(origin + '/campaign')).status,404);
    const result = await http(origin + '/api/campaign', {method:'POST', body:'{}',
      headers:{Origin:origin, 'X-Preview':'1', 'Content-Type':'application/json'}});
    assert.equal(result.status,400);
  } finally { await stopPreview(child); }
});
