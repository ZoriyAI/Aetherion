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
    if (!/^campaign[-a-z]*\.(mjs|css|html)$/.test(name)) continue;
    const source = await readFile(join(client, name), 'utf8');
    assert.doesNotMatch(source, /AETHERION_AI_KEY|AETHERION_JEV_|TYPESAFE_API_KEY|Authorization\s*:|Bearer\s/i, name);
  }
});

const network = Object.entries(networkInterfaces()).find(([,rows]) =>
  rows.filter(row => row.family === 'IPv4' && !row.internal).length === 1 &&
  rows.some(row => row.family === 'IPv4' && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(row.address)));

test('verified run.sh launch preserves server-only config paths without browser or log disclosure', {skip:!network}, async () => {
  const [nic, rows] = network, {address} = rows.find(row => row.family === 'IPv4');
  const root = await mkdtemp(join(tmpdir(), 'aetherion-campaign-launcher-'));
  const zip = join(root, 'test-distribution.zip');
  const script = 'cat > "$3/input"\n' +
    'printf "%s\\n" "${AETHERION_REFERENCE_CONFIG-unset}" "${AETHERION_REFERENCE_URL-unset}" > "$3/reference-environment"\n' +
    'printf "%s\\n" "$AETHERION_AI_PORT" "$AETHERION_AI_MODEL" "${AETHERION_AI_KEY_FILE-unset}" "${AETHERION_AI_KEY-unset}" > "$3/environment"\n' +
    'printf "%s\\n" "${AETHERION_JEV_CONFIG-unset}" "${AETHERION_JEV_KEY-unset}" "${AETHERION_JEV_ENABLED-unset}" "${AETHERION_JEV_MODEL-unset}" "${AETHERION_JEV_KEY_FILE-unset}" "${TYPESAFE_API_KEY-unset}" > "$3/jev-environment"\n' +
    'printf \'{"status":200,"view":null}\\n\'\n';
  await promisify(execFile)('python3', ['-c',
    'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("server-app-2.0.0-dev/bin/server-app",sys.argv[2]); z.close()', zip, script]);
  const checksum = createHash('sha256').update(await readFile(zip)).digest('hex');
  const port = await unusedPort(address), origin = `http://${address}:${port}`;
  const env = {...process.env, AETHERION_CAMPAIGN:'1', AETHERION_PREVIEW_HOME:root,
    AETHERION_PREVIEW_PORT:String(port), AETHERION_AI_PORT:'18081', AETHERION_AI_MODEL:'cluster-test-only',
    AETHERION_AI_KEY_FILE:'/private/test-only/cluster.key', AETHERION_AI_KEY:'synthetic-key-not-for-client',
    AETHERION_REFERENCE_CONFIG:'/private/test-only/reference.json', AETHERION_REFERENCE_URL:'fake-forbidden',
    AETHERION_JEV_CONFIG:'/private/test-only/jev.json', AETHERION_JEV_KEY:'synthetic-jev-key-not-for-client',
    AETHERION_JEV_ENABLED:'1', AETHERION_JEV_MODEL:'untrusted-model', AETHERION_JEV_KEY_FILE:'/private/ignored.key',
    TYPESAFE_API_KEY:'synthetic-provider-key-not-for-client'};
  const privateValues = [env.AETHERION_AI_KEY_FILE, env.AETHERION_AI_KEY, env.AETHERION_JEV_CONFIG,
    env.AETHERION_REFERENCE_CONFIG, env.AETHERION_REFERENCE_URL, env.AETHERION_JEV_KEY, env.AETHERION_JEV_MODEL, env.AETHERION_JEV_KEY_FILE, env.TYPESAFE_API_KEY];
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
    assert.deepEqual((await readFile(join(root,checksum,'samples','campaigns',digest,'jev-environment'), 'utf8')).trim().split('\n'),
      [env.AETHERION_JEV_CONFIG,'unset','unset','unset','unset','unset']);
    assert.deepEqual((await readFile(join(root,checksum,'samples','campaigns',digest,'reference-environment'), 'utf8')).trim().split('\n'),
      [env.AETHERION_REFERENCE_CONFIG,'unset']);
    const client = fileURLToPath(new URL('../../../pilot-v2/mobile-shell/src/browser/', import.meta.url));
    const paths = ['/', '/campaign', '/health', ... (await readdir(client))
      .filter(name => /^campaign[-a-z]*\.(mjs|css)$/.test(name)).map(name => '/client/' + name)];
    assert.ok(paths.includes('/client/campaign-gear-words.mjs'));
    assert.ok(paths.includes('/client/campaign-service-log.mjs'));
    assert.ok(paths.includes('/client/campaign-personal-pages.mjs'));
    assert.ok(paths.includes('/client/campaign-reference.mjs'));
    assert.ok(paths.includes('/client/campaign-fact-log.mjs'));
    for (const name of ['growth','growth-words']) assert.ok(paths.includes(`/client/campaign-${name}.mjs`));
    for (const name of ['finale','finale-contract','finale-words']) assert.ok(paths.includes(`/client/campaign-${name}.mjs`));
    assert.ok(paths.includes('/client/campaign-fact-words.mjs'));
    assert.ok(paths.includes('/client/campaign-gear-contract.mjs'));
    assert.ok(paths.includes('/client/campaign-purchase.mjs'));
    assert.ok(paths.includes('/client/campaign-journey.mjs'));
    assert.ok(paths.includes('/client/campaign-purchase-words.mjs'));
    for (const path of paths) {
      const resource = await http(origin + path, {headers:{Cookie:cookie}});
      assert.equal(resource.status,200,path);
      for (const secret of privateValues) {
        assert.ok(!resource.text.includes(secret), path + ' must not expose key data');
      }
      assert.doesNotMatch(resource.text, /AETHERION_AI_KEY_FILE|AETHERION_REFERENCE_|AETHERION_JEV_|TYPESAFE_API_KEY|synthetic-key-not-for-client/);
    }
    for (const secret of privateValues) assert.ok(!reply.text.includes(secret), 'API must not expose server configuration');
    await stopPreview(child);
    const disabledEnv = {...env};
    delete disabledEnv.AETHERION_JEV_CONFIG;
    delete disabledEnv.AETHERION_REFERENCE_CONFIG;
    child = await startPreview('/bin/bash', [launcher, zip, nic, checksum], disabledEnv, origin, join(root, 'disabled-server.log'));
    const disabledPage = await http(origin + '/');
    const disabledCookie = disabledPage.headers['set-cookie'][0].split(';')[0];
    const disabledReply = await http(origin + '/api/campaign', {method:'POST',body:'{}',
      headers:{Cookie:disabledCookie,Origin:origin,'X-Preview':'1','Content-Type':'application/json'}});
    assert.equal(disabledReply.status,200);
    const disabledDigest = createHash('sha256').update(disabledCookie.split('=')[1]).digest('hex');
    assert.deepEqual((await readFile(join(root,checksum,'samples','campaigns',disabledDigest,'jev-environment'), 'utf8')).trim().split('\n'),
      ['unset','unset','unset','unset','unset','unset'], 'absent config must not discover legacy Jev settings');
  } finally { await stopPreview(child); }
  for (const name of ['server.log', 'disabled-server.log']) {
    const log = await readFile(join(root, name), 'utf8');
    for (const secret of privateValues) assert.ok(!log.includes(secret), 'preview log must not expose server configuration');
  }
});
