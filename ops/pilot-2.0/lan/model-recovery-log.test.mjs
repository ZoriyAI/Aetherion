import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {reportCampaign} from './operator-log.mjs';
import {campaignRunner,campaignStreamRunner,campaignLimits} from './campaign-access.mjs';

const events=['WAITING','RETRYING','RECOVERED','UNAVAILABLE','CANCELLED'];
const levels=['WARN','INFO','INFO','ERROR','INFO'];
const prefixes=['WARNING: ','INFO: ','INFO: ','SEVERE: ','INFO: '];
const diagnostic=reason=>`component=model_transport stage=recovery reason=${reason}`;
const expected=events.map((reason,i)=>`${levels[i]} ${diagnostic(reason)}`);
async function capture(action) {
  const lines=[],previous=console.error;
  console.error=line=>lines.push(line);
  try {await action();} finally {console.error=previous;}
  return lines;
}

test('all five JVM recovery codes survive bare and standard logger prefixes with metrics off and on',async()=>{
  for(const env of [{},{AETHERION_STORY_METRICS:'1'}]) {
    for(const prefixed of [false,true]) {
      const body=events.map((reason,i)=>(prefixed?prefixes[i]:'')+diagnostic(reason)).join('\r\n');
      assert.deepEqual(await capture(()=>reportCampaign(body,env)),expected);
    }
  }
});

test('recovery diagnostics reject private text, unknown codes, suffixes and malformed prefixes',async()=>{
  const valid=diagnostic('RECOVERED'),canary='PRIVATE-RECOVERY-CANARY';
  const rejected=[canary,diagnostic(canary),diagnostic('RECOVERED_OTHER'),valid+' '+canary,
    valid+' elapsedMs=12',valid+' elapsedMs=-1',valid+' elapsedMs=Infinity',
    'DEBUG: '+valid,'WARN: '+valid,'INFO:'+valid,'INFO: INFO: '+valid,
    canary+' '+valid,valid+'\r'+canary,valid+'\u001b[0m',valid+'\0',
    valid.replace('model_transport','model_transport_'+canary),valid.replace('recovery','other'),
    valid.replace('reason=','reason ='),valid+' '.repeat(300)];
  assert.deepEqual(await capture(()=>reportCampaign(rejected.join('\n'),{})),[]);
});

test('one-shot and framed campaign children both deliver safe JVM recovery diagnostics',async()=>{
  const home=await mkdtemp(join(tmpdir(),'aetherion-recovery-log-'));
  await mkdir(join(home,'bin'));
  await writeFile(join(home,'bin/server-app'),'exec node "$PWD/worker.mjs" "$@"\n');
  const body=events.map((reason,i)=>prefixes[i]+diagnostic(reason)).join('\n')+'\n'+diagnostic('RECOVERED')+' PRIVATE-RECOVERY-CANARY\n';
  await writeFile(join(home,'worker.mjs'),`
    const diagnostics=${JSON.stringify(body)};
    if(process.argv.includes('--campaign-stream')) {
      let pending=Buffer.alloc(0);
      process.stdin.on('data',chunk=>{
        pending=Buffer.concat([pending,chunk]);
        if(pending.length<8 || pending.length<8+pending.readInt32BE(4))return;
        process.stderr.write(diagnostics,()=>{
          const body=Buffer.from('{"status":200,"view":null}'),head=Buffer.alloc(8);
          pending.copy(head,0,0,4);head.writeInt32BE(body.length,4);
          process.stdout.write(Buffer.concat([head,body]));pending=Buffer.alloc(0);
        });
      });
    } else {
      process.stdin.resume();process.stdin.on('end',()=>process.stderr.write(diagnostics,()=>console.log('{"status":200,"view":null}')));
    }
  `);
  for(const stream of [false,true]) {
    const run=stream?campaignStreamRunner(home,process.env,{...campaignLimits,timeout:3000,shutdown:200}):
      campaignRunner(home,process.env,{timeout:3000,output:65536});
    const lines=await capture(async()=>{
      try {assert.equal((await run(home,Buffer.from('{}'))).status,200);}
      finally {if(stream)await run.close();}
    });
    assert.deepEqual(lines.filter(line=>line.includes('component=model_transport')),expected);
    assert.ok(!lines.join('\n').includes('PRIVATE-RECOVERY-CANARY'));
  }
});
