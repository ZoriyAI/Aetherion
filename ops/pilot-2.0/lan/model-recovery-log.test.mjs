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
const recoverySample=(reason='RECOVERED',replace={})=>{
  const fields={request_id:'1',reason,first_reason:'HTTP_STATUS',first_status:'503',final_reason:'NONE',final_status:'null',
    first_post_ms:'140',readiness_ms:'81900',readiness_polls:'19',readiness_outcome:'READY',retry_ms:'960',...replace};
  return 'component=model_transport stage=recovery '+Object.entries(fields).map(([key,value])=>key+'='+value).join(' ');
};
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

test('structured recovery fields survive exact JVM logger prefixes without opting into usage metrics',async()=>{
  const waiting=recoverySample('WAITING',{readiness_ms:'null',readiness_polls:'0',readiness_outcome:'null',retry_ms:'null'});
  const retrying=recoverySample('RETRYING',{retry_ms:'null'}),recovered=recoverySample();
  const unavailable=recoverySample('UNAVAILABLE',{final_reason:'HTTP_STATUS',final_status:'502'});
  const cancelled=recoverySample('CANCELLED',{final_reason:'CANCELLED',readiness_outcome:'CANCELLED',retry_ms:'null'});
  const samples=[waiting,retrying,recovered,unavailable,cancelled];
  for(const env of [{},{AETHERION_STORY_METRICS:'1'}])for(const prefixed of [false,true]) {
    const body=samples.map((line,i)=>(prefixed?prefixes[i]:'')+line).join('\r\n');
    assert.deepEqual(await capture(()=>reportCampaign(body,env)),samples.map((line,i)=>levels[i]+' '+line));
  }
});

test('structured recovery rejects forged fields, private suffixes, unbounded numbers and false success',async()=>{
  const valid=recoverySample(),canary='PRIVATE-RECOVERY-CANARY';
  const changes=[{request_id:'0'},{request_id:'01'},{request_id:'9223372036854775808'},
    {first_reason:canary},{first_reason:'NONE'},{first_status:'200'},{first_status:'600'},{first_status:'null'},
    {first_reason:'UNKNOWN'},{first_reason:'CONNECT_REFUSED',first_status:'503'},
    {final_reason:'HTTP_STATUS',final_status:'503'},{final_reason:'NONE',final_status:'503'},
    {first_post_ms:'null'},{first_post_ms:'-1'},{first_post_ms:'86400001'},{readiness_ms:'Infinity'},
    {readiness_ms:'1.5'},{readiness_ms:'01'},{readiness_ms:'1e3'},{readiness_ms:'null'},
    {readiness_polls:'1'},{readiness_polls:'1025'},{readiness_polls:'-1'},{readiness_polls:'01'},
    {readiness_outcome:'DEADLINE'},{readiness_outcome:'null'},{readiness_outcome:canary},
    {retry_ms:'null'},{retry_ms:'-1'},{retry_ms:'86400001'},{retry_ms:'NaN'},
  ];
  const malformed=[valid+' '+canary,valid+' model='+canary,valid+' retry_ms=1',valid+' ',valid+'\r'+canary,
    valid+'\0',valid+'\u001b[0m','DEBUG: '+valid,'WARN: '+valid,'INFO:'+valid,'INFO: INFO: '+valid,
    canary+' '+valid,valid.replace('request_id=1 reason=RECOVERED','reason=RECOVERED request_id=1'),
    valid.replace(' first_status=503',''),valid+' '.repeat(512),valid.replace('first_reason=','first_reason =')];
  assert.deepEqual(await capture(()=>reportCampaign([...changes.map(fields=>recoverySample('RECOVERED',fields)),...malformed].join('\n'),{})),[]);
});

test('structured terminal failures preserve unknown stages and finite bounds without claiming recovery',async()=>{
  const beforeDispatch=recoverySample('CANCELLED',{first_reason:'CANCELLED',first_status:'null',final_reason:'CANCELLED',
    first_post_ms:'null',readiness_ms:'null',readiness_polls:'0',readiness_outcome:'null',retry_ms:'null'});
  const exhausted=recoverySample('UNAVAILABLE',{final_reason:'HTTP_STATUS',final_status:'503',readiness_outcome:'DEADLINE',retry_ms:'null'});
  const unknown=recoverySample('UNAVAILABLE',{first_reason:'UNKNOWN',first_status:'null',final_reason:'UNKNOWN',
    readiness_ms:'null',readiness_polls:'0',readiness_outcome:'null',retry_ms:'null'});
  const bounded=recoverySample('UNAVAILABLE',{request_id:'9223372036854775807',final_reason:'UNKNOWN',first_post_ms:'86400000',
    readiness_ms:'120000',readiness_polls:'1024',retry_ms:'86400000'});
  const lines=[beforeDispatch,exhausted,unknown,bounded];
  assert.deepEqual(await capture(()=>reportCampaign(lines.join('\n'),{})),lines.map((line,i)=>(i===0?'INFO ':'ERROR ')+line));
  const previous=console.error;console.error=()=>{throw Error('PRIVATE-RECOVERY-CANARY');};
  try {assert.doesNotThrow(()=>reportCampaign(lines.join('\n'),{}));}finally{console.error=previous;}
});

test('one-shot and framed campaign children both deliver safe JVM recovery diagnostics',async()=>{
  const home=await mkdtemp(join(tmpdir(),'aetherion-recovery-log-'));
  await mkdir(join(home,'bin'));
  await writeFile(join(home,'bin/server-app'),'exec node "$PWD/worker.mjs" "$@"\n');
  const longSample=recoverySample('RECOVERED',{request_id:'9223372036854775807',first_post_ms:'86400000',
    readiness_ms:'120000',readiness_polls:'1024',retry_ms:'86400000'});
  assert.ok(('INFO: '+longSample).length>256);
  const body=events.map((reason,i)=>prefixes[i]+diagnostic(reason)).join('\n')+'\nINFO: '+longSample+'\n'+
    longSample+' PRIVATE-RECOVERY-CANARY\n'+recoverySample('RECOVERED',{retry_ms:'null'})+'\n';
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
    assert.deepEqual(lines.filter(line=>line.includes('component=model_transport')),[...expected,'INFO '+longSample]);
    assert.ok(!lines.join('\n').includes('PRIVATE-RECOVERY-CANARY'));
  }
});

test('a recovered transport stream cannot turn a rejected campaign result into success',async()=>{
  const home=await mkdtemp(join(tmpdir(),'aetherion-recovery-failure-'));
  await mkdir(join(home,'bin'));
  await writeFile(join(home,'bin/server-app'),'exec node "$PWD/worker.mjs" "$@"\n');
  const sample=recoverySample(),forged=recoverySample('RECOVERED',{final_reason:'UNKNOWN'});
  await writeFile(join(home,'worker.mjs'),`
    let pending=Buffer.alloc(0);
    process.stdin.on('data',chunk=>{
      pending=Buffer.concat([pending,chunk]);
      if(pending.length<8 || pending.length<8+pending.readInt32BE(4))return;
      process.stderr.write(${JSON.stringify('INFO: '+sample+'\n'+forged+'\n')},()=>{
        const body=Buffer.from('{"status":503,"view":null}'),head=Buffer.alloc(8);
        pending.copy(head,0,0,4);head.writeInt32BE(body.length,4);
        process.stdout.write(Buffer.concat([head,body]));pending=Buffer.alloc(0);
      });
    });
  `);
  const run=campaignStreamRunner(home,process.env,{...campaignLimits,timeout:3000,shutdown:200});
  const lines=await capture(async()=>{
    try {assert.deepEqual(await run(home,Buffer.from('{}')),{status:503,view:null});}
    finally {await run.close();}
  });
  assert.deepEqual(lines.filter(line=>line.includes('component=model_transport')),['INFO '+sample]);
  assert.ok(lines.some(line=>line.startsWith('ERROR OPERATOR ') && line.includes('"cause":"JVM_503"') && line.includes('"outcome":"FAILED"')));
});
