import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, stat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { CampaignAccess, campaignBody, campaignEnvironment, campaignEnvelope, campaignRunner, campaignLimits, campaignRuntime, campaignMetrics, recallDiagnostics } from './campaign-access.mjs';

const owner = 'a'.repeat(64), other = 'b'.repeat(64);
const fresh = () => mkdtemp(join(tmpdir(), 'aetherion-campaign-contract-'));
const read = Buffer.from('{}');

test('browser digest directories are private, stable after restart and separate from samples', async () => {
  const root = await fresh(), calls = [];
  const run = async (dir, bytes) => { calls.push({dir, bytes}); return {status:200, view:null}; };
  const first = new CampaignAccess(root, run);
  await first.request(owner, read);
  await first.request(other, read);
  await new CampaignAccess(root, run).request(owner, read);
  assert.equal(calls[0].dir, calls[2].dir);
  assert.notEqual(calls[0].dir, calls[1].dir);
  assert.equal(calls[0].dir, join(root, 'campaigns', createHash('sha256').update(owner).digest('hex')));
  for (const dir of [join(root, 'campaigns'), calls[0].dir, calls[1].dir]) {
    assert.equal((await stat(dir)).mode & 0o077, 0);
  }
  assert.equal(calls[0].bytes, read);
  await assert.rejects(first.request(null, read), {status:403});
  await assert.rejects(first.request('../escape', read), {status:403});
  await assert.rejects(first.request(owner, Buffer.alloc(65537)), {status:400});
});

test('never follow a replaced campaigns root or browser directory', async () => {
  for (const level of ['campaigns', 'browser']) {
    const root = await fresh(), outside = await fresh();
    const digest = createHash('sha256').update(owner).digest('hex');
    if (level === 'browser') await mkdir(join(root, 'campaigns'), {mode:0o700});
    await symlink(outside, level === 'campaigns' ? join(root, 'campaigns') : join(root, 'campaigns', digest));
    await assert.rejects(new CampaignAccess(root, async () => assert.fail('must not run')).request(owner, read), {status:503});
  }
});

test('one active JVM and three queued requests, overflow fails and failure releases queue', async () => {
  const root = await fresh(), gates = [], starts = [];
  const api = new CampaignAccess(root, async (_dir, bytes) => {
    starts.push(bytes.toString());
    await new Promise(resolve => gates.push(resolve));
    if (bytes.toString() === 'bad') throw new Error('adapter failure');
    return {status:200, view:null};
  });
  const requests = ['bad', '2', '3', '4'].map(value => api.request(owner, Buffer.from(value)));
  const failure = assert.rejects(requests[0], /adapter failure/);
  await assert.rejects(api.request(other, read), {status:503});
  for (let i = 0; i < requests.length; i++) {
    while (gates.length <= i) await new Promise(resolve => setTimeout(resolve, 2));
    assert.equal(starts.length, i + 1);
    gates[i]();
    if (i === 0) await failure; else await requests[i];
  }
  assert.deepEqual(starts, ['bad', '2', '3', '4']);
});

test('framing is bounded and exact malformed/duplicate JSON reaches strict Kotlin unchanged', async () => {
  const raw = Buffer.from(' {"verb":"CREATE", "verb":"REJECT"} ');
  const request = (bytes, headers = {}) => Object.assign(Readable.from([bytes]), {headers:{
    'content-type':'application/json', 'content-length':String(bytes.length), ...headers,
  }});
  assert.deepEqual(await campaignBody(request(raw)), raw);
  const full=Buffer.alloc(65536,32);
  assert.deepEqual(await campaignBody(request(full)),full);
  await assert.rejects(campaignBody(request(Buffer.alloc(65537,32))),{status:400});
  for (const headers of [
    {'content-type':'text/plain'}, {'content-length':'65537'}, {'content-length':'0'},
    {'content-length':undefined}, {'content-length':'1'}, {'content-length':'100'},
    {'transfer-encoding':'chunked'}, {'content-encoding':'gzip'},
  ]) await assert.rejects(campaignBody(request(raw, headers)), {status:400});
  const invalid = Buffer.from([0xff]);
  assert.deepEqual(await campaignBody(request(invalid)), invalid);
});

test('only server AI settings and reviewed config paths are allowlisted; raw keys, JVM injection and proxies stay out', () => {
  const env = campaignEnvironment({PATH:'/bin', HOME:'/private', JAVA_HOME:'/jdk',
    AETHERION_AI_PORT:'18081', AETHERION_AI_MODEL:'test-model', AETHERION_RECALL:'0',
    AETHERION_AI_KEY_FILE:'/private/test-key.file', AETHERION_AI_KEY:'synthetic-key-must-not-pass',
    AETHERION_REFERENCE_CONFIG:'/private/test-only/reference.json', AETHERION_REFERENCE_URL:'untrusted-reference',
    AETHERION_JEV_CONFIG:'/private/test-only/jev.json', AETHERION_JEV_KEY:'synthetic-jev-key-must-not-pass',
    AETHERION_JEV_ENABLED:'1', AETHERION_JEV_MODEL:'untrusted-model', AETHERION_JEV_KEY_FILE:'/private/ignored.key',
    TYPESAFE_API_KEY:'synthetic-provider-key-must-not-pass',
    JAVA_OPTS:'injected', JAVA_TOOL_OPTIONS:'injected', JDK_JAVA_OPTIONS:'injected',
    HTTP_PROXY:'private', AETHERION_CAMPAIGN:'1', EXAMPLE_SECRET:'secret'});
  assert.deepEqual(env, {PATH:'/bin', HOME:'/private', JAVA_HOME:'/jdk', LANG:'C.UTF-8',
    JAVA_OPTS:'-Xmx192m', AETHERION_AI_PORT:'18081', AETHERION_AI_MODEL:'test-model',
    AETHERION_AI_KEY_FILE:'/private/test-key.file', AETHERION_RECALL:'0',
    AETHERION_REFERENCE_CONFIG:'/private/test-only/reference.json', AETHERION_JEV_CONFIG:'/private/test-only/jev.json'});
  assert.ok(!Object.hasOwn(campaignEnvironment({}), 'AETHERION_REFERENCE_CONFIG'));
  assert.ok(!Object.hasOwn(campaignEnvironment({}), 'AETHERION_AI_KEY_FILE'));
  assert.ok(!Object.hasOwn(campaignEnvironment({}), 'AETHERION_JEV_CONFIG'), 'absent config must remain absent');
});

test('the campaign receives the optional architect model profile', () => {
  const profile = { AETHERION_ARCHITECT_AI_PORT:'11434', AETHERION_ARCHITECT_AI_MODEL:'architect-test',
    AETHERION_ARCHITECT_AI_KEY_FILE:'/local/architect.key' };
  const environment = campaignEnvironment(profile);
  for (const [name, value] of Object.entries(profile)) assert.equal(environment[name], value);
  for (const name of Object.keys(profile)) assert.ok(!Object.hasOwn(campaignEnvironment({}), name));
});

test('opening roster remains absent by default and relays explicit enable and disable values', () => {
  assert.ok(!Object.hasOwn(campaignEnvironment({}), 'AETHERION_OPENING_ROSTER'));
  for (const value of ['1', '0']) {
    assert.equal(campaignEnvironment({AETHERION_OPENING_ROSTER:value}).AETHERION_OPENING_ROSTER, value);
  }
});

test('per-request child receives opening roster without enabling it for an unset source', async () => {
  const home = await fresh();
  await mkdir(join(home, 'bin'));
  await writeFile(join(home, 'bin/server-app'), `cat >/dev/null
printf '%s' "\${AETHERION_OPENING_ROSTER-unset}" > "$3"
printf '{"status":200,"view":null}\\n'
`);
  for (const value of [undefined, '1', '0']) {
    const source = {...process.env};
    delete source.AETHERION_OPENING_ROSTER;
    if (value !== undefined) source.AETHERION_OPENING_ROSTER = value;
    const capture = join(home, 'roster-' + String(value));
    await campaignRunner(home, source)(capture, read);
    assert.equal(await readFile(capture, 'utf8'), value ?? 'unset');
  }
});

test('JVM deadline covers two sequential model read/connect budgets and commit overhead', () => {
  assert.ok(campaignLimits.timeout >= 2 * (240000 + 3000) + 10000);
});

test('only the complete one-line Kotlin wrapper is exposed', () => {
  for (const status of [200,400,409,503]) {
    assert.deepEqual(campaignEnvelope(JSON.stringify({status,view:null}) + '\n'), {status,view:null});
  }
  for (const output of ['log\n{"status":200,"view":null}', '{"status":200}',
    '{"status":201,"view":null}', '{"status":400,"view":{}}',
    '{"status":200,"view":[],"secret":"private"}', '{"status":200,"view":[]}']) {
    assert.throws(() => campaignEnvelope(output));
  }
});

test('opaque game identity crosses the wrapper outside the unchanged handoff projection', () => {
  const view = {phase:'HANDOFF',revision:5,seat:'p2'};
  const envelope = {status:200,view,gameId:'a'.repeat(32)};
  assert.deepEqual(campaignEnvelope(JSON.stringify(envelope)),envelope);
  assert.deepEqual(Object.keys(envelope.view).sort(),['phase','revision','seat']);
  for (const gameId of [null,0,{},'', 'A'.repeat(32),'a'.repeat(31),'a'.repeat(33)]) {
    assert.throws(() => campaignEnvelope(JSON.stringify({...envelope,gameId})));
  }
  for (const invalid of [{...envelope,secret:'private'},{...envelope,view:null},
    ...[400,409,503].map(status => ({status,view:null,gameId:envelope.gameId}))]) {
    assert.throws(() => campaignEnvelope(JSON.stringify(invalid)));
  }
});

test('real child stdin preserves exact bytes; timeout and noisy output fail closed', async () => {
  const home = await fresh();
  await mkdir(join(home, 'bin'));
  const script = join(home, 'bin', 'server-app');
  const captured = join(home, 'stdin');
  await writeFile(script, 'cat > "$3"\nprintf \'{"status":200,"view":null}\\n\'\n');
  const run = campaignRunner(home, process.env);
  const raw = Buffer.from(' {"duplicate":1,"duplicate":2}\n');
  assert.deepEqual(await run(captured, raw), {status:200,view:null});
  assert.deepEqual(await readFile(captured), raw);
  const bound = {status:200,view:{phase:'HANDOFF',revision:5,seat:'p2'},gameId:'a'.repeat(32)};
  await writeFile(script, 'cat > "$3"\nprintf \'%s\\n\' \'' + JSON.stringify(bound) + '\'\n');
  assert.deepEqual(await run(captured, raw),bound,'real child preserves top-level identity without altering view');
  await writeFile(script, 'exec /bin/sleep 10\n');
  const begin = Date.now();
  await assert.rejects(campaignRunner(home, process.env, {timeout:30,output:1024})(captured, read), {status:503});
  assert.ok(Date.now() - begin < 3000);
  await writeFile(script, 'printf \'private-log\\n{"status":200,"view":null}\\n\'\n');
  await assert.rejects(run(captured, read), {status:503});
  await writeFile(script, 'printf "%2048s" "x"\n');
  await assert.rejects(campaignRunner(home, process.env, {timeout:1000,output:1024})(captured, read), {status:503});
});

test('campaign JVM uses its private scratch with spaces, rejecting a symlink and option injection', async () => {
  const home = await fresh(), samples = join(home, 'private table');
  await mkdir(join(home, 'bin'));
  await writeFile(join(home, 'bin', 'server-app'), `cat >/dev/null
echo "$JAVA_OPTS" > "$3"
echo '{"status":200,"view":null}'
`);
  const run = await campaignRuntime(home, samples);
  const capture = join(home, 'options');
  await run(capture, read);
  const scratch = join(samples, 'jvm-tmp');
  assert.equal((await stat(scratch)).mode & 0o777, 0o700);
  assert.equal((await readFile(capture, 'utf8')).trim(), "-Xmx192m '-Djava.io.tmpdir=" + scratch + "'");
  await symlink(samples, join(home, 'jvm-tmp'));
  await assert.rejects(campaignRuntime(home, home), {status:503});
  await assert.rejects(campaignRuntime(home, home + "' -Xmx2g '"), {status:503});
});

test('transport measurements are opt-in and never forward arbitrary stderr or context', () => {
  const row = 'STORY_METRICS role=TACTIC calls=1 transportRetries=0 ms=124 completed=true input=null output=16';
  assert.equal(campaignEnvironment({AETHERION_STORY_METRICS:'1'}).AETHERION_STORY_METRICS, '1');
  assert.equal(campaignEnvironment({AETHERION_STORY_METRICS:'true'}).AETHERION_STORY_METRICS, undefined);
  const bad = ['private', 'prefix ' + row, row + ' private', row.replace('TACTIC', 'private'), row.replace('16', '-1')];
  assert.deepEqual(campaignMetrics([row, ...bad].join('\n')), [row]);
});


test('recall notices forward only known degradation codes, never arbitrary stderr', () => {
  const reasons = ['VECTOR_LIBRARY_UNAVAILABLE', 'PYTHON_UNAVAILABLE', 'MODEL_UNAVAILABLE',
    'TOKENIZER_UNAVAILABLE', 'SEARCH_FAILED'];
  const rows = reasons.map(reason => 'EPISODE_RECALL status=DEGRADED reason=' + reason);
  const invalid = ['warning', rows[0] + ' path=/private', 'prefix ' + rows[1],
    rows[2].replace('MODEL_UNAVAILABLE', 'UNKNOWN'), rows[3].replace('DEGRADED', 'OK')];
  assert.deepEqual(recallDiagnostics([...rows, ...invalid].join('\r\n')), rows);
  assert.deepEqual(recallDiagnostics(''), []);
});

test('reference diagnostics never forward paths, arbitrary text or provider responses', () => {
  const safe = ['REFERENCE status=DISABLED reason=INVALID_CONFIG','REFERENCE status=DISABLED reason=LOOKUP_FAILED'];
  const bad = [safe[0]+' /private/config', 'other '+safe[1], 'REFERENCE status=DISABLED reason=not-safe'];
  assert.deepEqual(recallDiagnostics([...safe,...bad].join('\n')),safe);
});

test('Jev transport and advice are counted separately without forwarding untrusted fields', () => {
  const sent = 'JEV_METRIC calls=1 outcome=success latencyMs=12 inputTokens=594 outputTokens=72 cost=0.000012474 noulAnswers=2';
  const failed = 'JEV_METRIC calls=1 outcome=transport_failure latencyMs=4000 inputTokens=null outputTokens=null cost=null noulAnswers=null';
  const valid = [sent, 'JEV_ADVICE accepted', failed, 'JEV_ADVICE unavailable', 'JEV_ADVICE abstained'];
  const invalid = [
    'JEV_ADVICE accepted private', 'JEV_ADVICE revoked', ' ' + sent, sent + ' private', sent + '\t',
    sent.replace('success', 'transport_failure'), sent.replace('calls=1', 'calls=2'),
    sent.replace('594', '1000000001'), sent.replace('=72', '=003'), sent.replace('Ms=12', 'Ms=86400001'),
    sent.replace('Answers=2', 'Answers=1025'), failed.replace('Tokens=null', 'Tokens=0'),
    ...['-1', '1e-9', '1000000.000000000000000001', '0.1234567890123456789', 'secret', 'NaN', '0'.repeat(300)]
      .map(cost => sent.replace('0.000012474', cost)),
  ];
  assert.deepEqual(campaignMetrics([...valid, ...invalid].join('\r\n')), valid);
});

test('one-shot 503 keeps fixed operator diagnostics only, even without story metrics',async()=>{
  const home=await fresh(),row='CAMPAIGN_FAILURE reason=PROVIDER_TIMEOUT lastRole=ACTIVITY';
  const rejected=[row+' private', 'context '+row, 'CAMPAIGN_FAILURE reason=PRIVATE lastRole=GM',
    'CAMPAIGN_FAILURE reason=PROPOSAL_JSON lastRole=UNKNOWN','STORY_METRICS role=GM calls=1 transportRetries=0 ms=3 completed=true input=null output=1'];
  await mkdir(join(home,'bin'));
  const script='cat > /dev/null\n'+[row,...rejected].map(line=>"echo '"+line+"' >&2\n").join('')+
    'echo \u0027{"status":503,"view":null}\u0027\n';
  await writeFile(join(home,'bin','server-app'),script);
  const lines=[],previous=console.error;
  console.error=line=>lines.push(line);
  try {
    const run=campaignRunner(home,{PATH:process.env.PATH,HOME:process.env.HOME});
    assert.deepEqual(await run(home,read),{status:503,view:null});
    assert.deepEqual(lines.filter(line=>!line.includes(' OPERATOR ')),['ERROR '+row]);
    assert.ok(lines.some(line=>line.includes('\"cause\":\"JVM_503\"')));
    assert.ok(!lines.join('\n').includes('private'));
  } finally { console.error=previous; }
});

test('the campaign JVM receives the operator recovery budget without inheriting unrelated settings', () => {
  const name = 'AETHERION_MODEL_RECOVERY_MS';
  assert.equal(Object.hasOwn(campaignEnvironment({}), name), false);
  for (const value of ['0', '90000', '120000']) {
    const child = campaignEnvironment({ [name]: value, AETHERION_UNRELATED: 'private' });
    assert.equal(child[name], value);
    assert.equal(Object.hasOwn(child, 'AETHERION_UNRELATED'), false);
  }
});

test('optimizer allowlist relays only its flag and interpreter, excluding Python injection and credentials', () => {
  const source = {AETHERION_OPTIMIZER:'1', AETHERION_ORTOOLS_PYTHON:'/private/optimizer/bin/python',
    AETHERION_ORTOOLS_TOKEN:'synthetic-secret', PYTHONPATH:'/injected', PYTHONHOME:'/injected',
    PIP_INDEX_URL:'https://synthetic-token.invalid', HTTP_PROXY:'synthetic-proxy'};
  const env = campaignEnvironment(source);
  assert.equal(env.AETHERION_OPTIMIZER, '1');
  assert.equal(env.AETHERION_ORTOOLS_PYTHON, source.AETHERION_ORTOOLS_PYTHON);
  for (const name of ['PYTHONPATH','PYTHONHOME','PIP_INDEX_URL','HTTP_PROXY','AETHERION_ORTOOLS_TOKEN']) {
    assert.ok(!Object.hasOwn(env, name));
  }
  for (const name of ['AETHERION_OPTIMIZER', 'AETHERION_ORTOOLS_PYTHON']) {
    assert.ok(!Object.hasOwn(campaignEnvironment({}), name));
  }
});

test('per-request child receives explicit optimizer settings across sanitized environment', async () => {
  const home = await fresh();
  await mkdir(join(home, 'bin'));
  await writeFile(join(home, 'bin/server-app'), `cat >/dev/null
printf '%s|%s|%s|%s' "\${AETHERION_OPTIMIZER-unset}" "\${AETHERION_ORTOOLS_PYTHON-unset}" "\${PYTHONPATH-unset}" "\${EXAMPLE_SECRET-unset}" > "$3"
printf '{"status":200,"view":null}\\n'
`);
  for (const flag of [undefined, '1', '0']) {
    const source = {PATH:process.env.PATH, HOME:home, PYTHONPATH:'/injected', EXAMPLE_SECRET:'synthetic-secret'};
    if (flag !== undefined) Object.assign(source, {AETHERION_OPTIMIZER:flag, AETHERION_ORTOOLS_PYTHON:'/private/optimizer/bin/python'});
    const capture = join(home, 'optimizer-' + String(flag));
    await campaignRunner(home, source)(capture, read);
    assert.equal(await readFile(capture, 'utf8'), `${flag ?? 'unset'}|${flag === undefined ? 'unset' : '/private/optimizer/bin/python'}|unset|unset`);
  }
});
