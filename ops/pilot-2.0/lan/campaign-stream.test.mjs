import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { campaignStreamRunner, campaignStreamSupported, campaignRuntime, campaignLimits } from './campaign-access.mjs';

const evidence = fileURLToPath(new URL('../../../../personal-facts/stream-node/', import.meta.url));
const limits = { ...campaignLimits, timeout: 3000, idle: 3000, shutdown: 100 };
const bytes = value => Buffer.from(JSON.stringify(value));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const worker = `
import { appendFileSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[4], events = join(process.cwd(), 'events');
appendFileSync(events, JSON.stringify({event:'start',pid:process.pid,dir})+'\\n');
let pending = Buffer.alloc(0), previous = 0;
function frame(seq, body, length=body.length) {
  const header = Buffer.alloc(8); header.writeInt32BE(seq); header.writeInt32BE(length,4);
  return Buffer.concat([header,body]);
}
function request(seq, raw) {
  appendFileSync(join(dir,'requests'),raw.toString('base64')+'\\n');
  let value;
  try { value = JSON.parse(raw); } catch { return process.stdout.write(frame(seq,Buffer.from('{"status":400,"view":null}'))); }
  const mode = value.mode;
  const body = Buffer.from(JSON.stringify({status:200,view:{pid:process.pid,dir,seq,raw:raw.toString('base64'),
    committed:existsSync(join(dir,'commit')) ? readFileSync(join(dir,'commit'),'utf8') : null,
    openingRoster:process.env.AETHERION_OPENING_ROSTER ?? null}}));
  if (mode === 'commit-exit') { writeFileSync(join(dir,'commit'),'once'); return process.exit(0); }
  if (mode === 'exit') return process.exit(0);
  if (mode === 'timeout') return;
  if (mode === 'stderr') {
    process.stderr.write('private-secret\\n'+'x'.repeat(512)+'\\n');
    process.stderr.write('EPISODE_RECALL status=DEGRADED reason=SEARCH_FAILED\\r\\n');
    process.stderr.write('CAMPAIGN_FAILURE reason=DATABASE lastRole=GM\\nCAMPAIGN_FAILURE reason=IO lastRole=private\\n');
    process.stderr.write('CAMPAIGN_FAILURE reason=NARRATION_REPLY_LIMIT lastRole=GM\\n');
    process.stderr.write('CAMPAIGN_FAILURE reason=NARRATION_PRIVATE lastRole=GM\\n');
    process.stderr.write('CAMPAIGN_FAILURE reason=NARRATION_REPLY_LIMIT lastRole=GM private\\n');
    process.stderr.write('STORY_METRICS role=GM calls=1 transportRetries=0 ms=3 completed=true input=null output=1\\n');
  }
  if (mode === 'stderr-overflow') { process.stderr.write('x'.repeat(300000)); return; }
  if (mode === 'wrong') return process.stdout.write(frame(seq+1,body));
  if (mode === 'repeat') return process.stdout.write(frame(previous,body));
  if (mode === 'zero-sequence') return process.stdout.write(frame(0,body));
  if (mode === 'negative-sequence') return process.stdout.write(frame(-1,body));
  if (mode === 'zero-length') return process.stdout.write(frame(seq,Buffer.alloc(0),0));
  if (mode === 'negative-length') return process.stdout.write(frame(seq,Buffer.alloc(0),-1));
  if (mode === 'large-length') return process.stdout.write(frame(seq,Buffer.alloc(0),262145));
  if (mode === 'partial-header') { process.stdout.write(frame(seq,body).subarray(0,4)); return process.exit(0); }
  if (mode === 'partial-body') { process.stdout.write(frame(seq,body,body.length+1)); return process.exit(0); }
  if (mode === 'noise') return process.stdout.write('private-noise');
  if (mode === 'json') return process.stdout.write(frame(seq,Buffer.from('{broken')));
  if (mode === 'envelope') return process.stdout.write(frame(seq,Buffer.from('{"status":200,"view":null,"private":true}')));
  if (mode === 'utf8') return process.stdout.write(frame(seq,Buffer.concat([Buffer.from('{"status":200,"view":{"x":"'),Buffer.from([255]),Buffer.from('"}}')])));
  if (mode === 'newline') return process.stdout.write(frame(seq,Buffer.concat([body,Buffer.from('\\n')])));
  if (mode === 'duplicate') return process.stdout.write(Buffer.concat([frame(seq,body),frame(seq,body)]));
  previous = seq;
  const packet = frame(seq,body);
  if (mode === 'fragment') {
    process.stdout.write(packet.subarray(0,3));
    setTimeout(()=>{ process.stdout.write(packet.subarray(3,9)); setTimeout(()=>process.stdout.write(packet.subarray(9)),2); },2);
  } else if (mode === 'slow') setTimeout(()=>process.stdout.write(packet),150);
  else process.stdout.write(packet);
}
process.stdin.on('data',chunk=>{
  pending=Buffer.concat([pending,chunk]);
  while(pending.length>=8 && pending.length>=8+pending.readInt32BE(4)) {
    const seq=pending.readInt32BE(), length=pending.readInt32BE(4), raw=pending.subarray(8,8+length);
    pending=pending.subarray(8+length); request(seq,raw);
  }
});
process.stdin.on('end',()=>{appendFileSync(events,JSON.stringify({event:'eof',pid:process.pid,dir})+'\\n');process.exit(0);});
`;

async function fixture() {
  await mkdir(evidence, { recursive: true, mode: 0o700 });
  const home = await mkdtemp(join(evidence, 'case-'));
  await mkdir(join(home, 'bin'));
  await writeFile(join(home, 'worker.mjs'), worker);
  await writeFile(join(home, 'bin/server-app'), 'exec node "$PWD/worker.mjs" "$@"\n');
  const a = join(home, 'a'), b = join(home, 'b');
  await mkdir(a); await mkdir(b);
  return { home, a, b, events: async () => (await readFile(join(home, 'events'), 'utf8')).trim().split('\n').map(JSON.parse) };
}

test('persistent child receives opening roster enable, disable and absent values', async () => {
  const f = await fixture();
  for (const value of [undefined, '1', '0']) {
    const source = {...process.env};
    delete source.AETHERION_OPENING_ROSTER;
    if (value !== undefined) source.AETHERION_OPENING_ROSTER = value;
    const run = campaignStreamRunner(f.home, source, limits);
    try { assert.equal((await run(f.a, bytes({}))).view.openingRoster, value ?? null); }
    finally { await run.close(); }
  }
});

test('real process reuses PID and increasing frames; preserves exact bytes and ordinary 400', async () => {
  const {home,a} = await fixture(), run = campaignStreamRunner(home, process.env, limits);
  try {
    const raw = Buffer.from(' {"duplicate":1,"duplicate":2,"text":"Привет"} ');
    const first = await run(a,raw), second = await run(a,bytes({mode:'fragment'}));
    assert.equal(first.view.raw,raw.toString('base64'));
    assert.equal(first.view.seq,1); assert.equal(second.view.seq,2);
    assert.equal(first.view.pid,second.view.pid);
    assert.deepEqual(await run(a,Buffer.from([255])),{status:400,view:null});
    assert.equal((await run(a,bytes({}))).view.seq,4);
  } finally { await run.close(); }
});

test('switching directories awaits natural EOF before starting next PID and never carries state', async () => {
  const f = await fixture(), run = campaignStreamRunner(f.home, process.env, limits);
  try {
    const first = await run(f.a,bytes({})), second = await run(f.b,bytes({})), third = await run(f.a,bytes({}));
    assert.notEqual(first.view.pid,second.view.pid); assert.notEqual(first.view.pid,third.view.pid);
    assert.equal(second.view.dir,f.b); assert.equal(third.view.dir,f.a);
    assert.equal(second.view.seq,1); assert.equal(third.view.seq,1);
    assert.deepEqual((await f.events()).map(row=>row.event),['start','eof','start','eof','start']);
  } finally { await run.close(); }
});

test('idle applies only after response; frees child by EOF and next request starts cold', async () => {
  const f = await fixture(), run = campaignStreamRunner(f.home, process.env, {...limits,idle:30});
  try {
    const first = await run(f.a,bytes({mode:'slow'}));
    await pause(80);
    assert.deepEqual((await f.events()).map(row=>row.event),['start','eof']);
    const second = await run(f.a,bytes({}));
    assert.notEqual(first.view.pid,second.view.pid); assert.equal(second.view.seq,1);
  } finally { await run.close(); }
});

test('parent exit closes its pipe naturally; the detached lifetime is not retained', async () => {
  const f = await fixture(), parent = join(f.home,'parent.mjs');
  const module = new URL('./campaign-access.mjs',import.meta.url).href;
  await writeFile(parent, `import { campaignStreamRunner } from ${JSON.stringify(module)};
const run = campaignStreamRunner(${JSON.stringify(f.home)},process.env);
await run(${JSON.stringify(f.a)},Buffer.from('{}')); process.exit(0);
`);
  await promisify(execFile)(process.execPath,[parent],{timeout:3000,maxBuffer:1024});
  // Parent exit closes the pipe. The child may still be scheduled to record EOF.
  const events = await f.events();
  assert.equal(events[0].event,'start');
  let terminated = false;
  for (let attempt = 0; attempt < 100 && !terminated; attempt++) {
    const info = await readFile('/proc/'+events[0].pid+'/stat','utf8').catch(error => {
      // Linux can reap the task between opening its proc entry and reading it.
      if (error.code !== 'ENOENT' && error.code !== 'ESRCH') throw error;
      return null;
    });
    terminated = info === null || /^[ZX] /u.test(info.slice(info.lastIndexOf(')')+2));
    if (!terminated) await pause(10);
  }
  assert.equal(terminated,true,'the former child must terminate after EOF');
  assert.deepEqual((await f.events()).map(row=>row.event),['start','eof']);
});

for (const mode of ['wrong','zero-sequence','negative-sequence','zero-length','negative-length','large-length',
  'partial-header','partial-body','noise','json','envelope','utf8','newline','duplicate','exit','stderr-overflow']) {
  test(mode+' fails closed, reaps without retry and permits only a new client request', async () => {
    const f = await fixture(), run = campaignStreamRunner(f.home, process.env, limits);
    try {
      await assert.rejects(run(f.a,bytes({mode})),{status:503});
      assert.equal((await readFile(join(f.a,'requests'),'utf8')).trim().split('\n').length,1);
      const reply = await run(f.a,bytes({}));
      assert.equal(reply.view.seq,1);
      assert.equal((await f.events()).filter(row=>row.event==='start').length,2);
    } finally { await run.close(); }
  });
}

test('a repeated prior response number cannot satisfy the second operation', async () => {
  const f = await fixture(), run = campaignStreamRunner(f.home, process.env, limits);
  try {
    await run(f.a,bytes({}));
    await assert.rejects(run(f.a,bytes({mode:'repeat'})),{status:503});
    assert.equal((await f.events()).filter(row=>row.event==='start').length,1);
  } finally { await run.close(); }
});

test('timeout closes one accepted attempt; committed response loss is never resubmitted', async () => {
  // Include real process startup in the normal fixture budget. The timeout case never replies.
  const f = await fixture(), run = campaignStreamRunner(f.home, process.env, limits);
  try {
    await assert.rejects(run(f.a,bytes({mode:'timeout'})),{status:503});
    await assert.rejects(run(f.a,bytes({mode:'commit-exit'})),{status:503});
    const reply = await run(f.a,bytes({}));
    assert.equal(reply.view.committed,'once');
    const attempts = (await readFile(join(f.a,'requests'),'utf8')).trim().split('\n');
    assert.deepEqual(attempts.map(line => JSON.parse(Buffer.from(line,'base64').toString('utf8'))),
      [{mode:'timeout'}, {mode:'commit-exit'}, {}]);
  } finally { await run.close(); }
});

test('one in-flight request and bounded input; only fixed-vocabulary stderr is emitted', async () => {
  const f = await fixture(), run = campaignStreamRunner(f.home, {...process.env,AETHERION_STORY_METRICS:'1'},limits);
  const captured = [], original = console.error;
  console.error = line => captured.push(line);
  try {
    const pending = run(f.a,bytes({mode:'slow'}));
    await assert.rejects(run(f.b,bytes({})),{status:503});
    await pending;
    await assert.rejects(run(f.a,Buffer.alloc(65537)),{status:503});
    await assert.rejects(run(f.a,Buffer.alloc(0)),{status:503});
    await run(f.a,bytes({mode:'stderr'}));
    await pause(20);
    assert.deepEqual(captured.filter(line=>!line.includes(' OPERATOR ')), ['WARN EPISODE_RECALL status=DEGRADED reason=SEARCH_FAILED',
      'ERROR CAMPAIGN_FAILURE reason=DATABASE lastRole=GM',
      'ERROR CAMPAIGN_FAILURE reason=NARRATION_REPLY_LIMIT lastRole=GM',
      'INFO STORY_METRICS role=GM calls=1 transportRetries=0 ms=3 completed=true input=null output=1']);
  } finally { console.error = original; await run.close(); }
});

test('exact marker opts in; absent marker and explicit zero retain the previous launcher', async () => {
  const f = await fixture(), marker = join(f.home,'protocol/campaign-stream-v1');
  await writeFile(join(f.home,'bin/server-app'),'cat > "$3/input"\nprintf \'{"status":200,"view":null}\\n\'\n');
  assert.equal(await campaignStreamSupported(f.home),false);
  let run = await campaignRuntime(f.home,join(f.home,'samples'),process.env,limits);
  assert.deepEqual(await run(f.a,bytes({})),{status:200,view:null});
  await mkdir(join(f.home,'protocol'));
  await writeFile(marker,'campaign-stream-v1\n');
  assert.equal(await campaignStreamSupported(f.home),true);
  run = await campaignRuntime(f.home,join(f.home,'samples'),{...process.env,AETHERION_CAMPAIGN_STREAM:'0'},limits);
  assert.deepEqual(await run(f.a,bytes({})),{status:200,view:null});
  await writeFile(join(f.home,'bin/server-app'),'exec node "$PWD/worker.mjs" "$@"\n');
  run = await campaignRuntime(f.home,join(f.home,'samples'),process.env,limits);
  try { assert.equal((await run(f.a,bytes({}))).view.seq,1); } finally { await run.close(); }
  for (const invalid of ['campaign-stream-v2\n','campaign-stream-v1','campaign-stream-v1\r\n','x'.repeat(100000)]) {
    await writeFile(marker,invalid);
    await assert.rejects(campaignStreamSupported(f.home),{status:503});
  }
  const linked = await fixture(); await mkdir(join(linked.home,'protocol'));
  await symlink(marker,join(linked.home,'protocol/campaign-stream-v1'));
  await assert.rejects(campaignStreamSupported(linked.home),{status:503});
});
