import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { http, unusedPort, startPreview, stopPreview } from './campaign-probe.mjs';

test('campaign browser modules contain no key file, raw key or provider authorization plumbing', async () => {
  const client = fileURLToPath(new URL('../../../pilot-v2/mobile-shell/src/browser/', import.meta.url));
  for (const name of await readdir(client)) {
    if (!/^campaign(?:-[a-z]+)?\.(mjs|css|html)$/.test(name)) continue;
    const source = await readFile(join(client, name), 'utf8');
    assert.doesNotMatch(source, /AETHERION_AI_KEY|Authorization\s*:|Bearer\s/i, name);
  }
});

const network = Object.entries(networkInterfaces()).find(([,rows]) =>
  rows.filter(row => row.family === 'IPv4' && !row.internal).length === 1 &&
  rows.some(row => row.family === 'IPv4' && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(row.address)));

test('verified run.sh launch preserves server AI port/model/key path and never serves key data', {skip:!network}, async () => {
  const [nic, rows] = network, {address} = rows.find(row => row.family === 'IPv4');
  const root = await mkdtemp(join(tmpdir(), 'aetherion-campaign-launcher-'));
  const zip = join(root, 'test-distribution.zip');
  const script = 'cat > "$3/input"\n' +
    'printf "%s\\n" "$AETHERION_AI_PORT" "$AETHERION_AI_MODEL" "${AETHERION_AI_KEY_FILE-unset}" "${AETHERION_AI_KEY-unset}" > "$3/environment"\n' +
    'printf \'{"status":200,"view":null}\\n\'\n';
  await promisify(execFile)('python3', ['-c',
    'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("server-app-2.0.0-dev/bin/server-app",sys.argv[2]); z.close()', zip, script]);
  const checksum = createHash('sha256').update(await readFile(zip)).digest('hex');
  const port = await unusedPort(address), origin = `http://${address}:${port}`;
  const env = {...process.env, AETHERION_CAMPAIGN:'1', AETHERION_PREVIEW_HOME:root,
    AETHERION_PREVIEW_PORT:String(port), AETHERION_AI_PORT:'18081', AETHERION_AI_MODEL:'cluster-test-only',
    AETHERION_AI_KEY_FILE:'/private/test-only/cluster.key', AETHERION_AI_KEY:'synthetic-key-not-for-client'};
  delete env.AETHERION_TABLE_FILE;
  const launcher = fileURLToPath(new URL('./run.sh', import.meta.url));
  let child;
  try {
    child = await startPreview('/bin/bash', [launcher, zip, nic, checksum], env, origin, join(root, 'server.log'));
    const page = await http(origin + '/');
    const cookie = page.headers['set-cookie'][0].split(';')[0];
    const reply = await http(origin + '/api/campaign', {method:'POST',body:'{}',
      headers:{Cookie:cookie,Origin:origin,'X-Preview':'1','Content-Type':'application/json'}});
    assert.equal(reply.status,200);
    const digest = createHash('sha256').update(cookie.split('=')[1]).digest('hex');
    const file = join(root,checksum,'samples','campaigns',digest,'environment');
    assert.deepEqual((await readFile(file, 'utf8')).trim().split('\n'),
      [env.AETHERION_AI_PORT,env.AETHERION_AI_MODEL,env.AETHERION_AI_KEY_FILE,'unset']);
    const client = fileURLToPath(new URL('../../../pilot-v2/mobile-shell/src/browser/', import.meta.url));
    const paths = ['/', '/campaign', '/health', ... (await readdir(client))
      .filter(name => /^campaign(?:-[a-z]+)?\.(mjs|css)$/.test(name)).map(name => '/client/' + name)];
    for (const path of paths) {
      const resource = await http(origin + path, {headers:{Cookie:cookie}});
      assert.equal(resource.status,200,path);
      for (const secret of [env.AETHERION_AI_KEY_FILE,env.AETHERION_AI_KEY]) {
        assert.ok(!resource.text.includes(secret), path + ' must not expose key data');
      }
      assert.doesNotMatch(resource.text, /AETHERION_AI_KEY_FILE|synthetic-key-not-for-client/);
    }
    assert.ok(!reply.text.includes(env.AETHERION_AI_KEY_FILE) && !reply.text.includes(env.AETHERION_AI_KEY));
  } finally { await stopPreview(child); }
});
