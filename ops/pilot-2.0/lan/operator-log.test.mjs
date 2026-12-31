import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {Readable} from 'node:stream';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {CampaignVoice} from './campaign-voice.mjs';
import {campaignRunner,campaignStreamRunner,campaignLimits} from './campaign-access.mjs';
import {createArchitect} from './world-architect.mjs';
import {failureCause,operatorError,operatorLog,loggedOperation,reportCampaign} from './operator-log.mjs';
const token='a'.repeat(64), privateText='PRIVATE-CANARY-VOICE-PLAYER-TOKEN';
const captured=async action=>{
  const lines=[],previous=console.error;
  console.error=line=>lines.push(line);
  try {await action(lines);} finally {console.error=previous;}
  assert.ok(!lines.join('\n').includes(privateText));
  assert.ok(!lines.join('\n').includes(token));
  return lines;
};
const rows=lines=>lines.filter(line=>line.includes(' OPERATOR ')).map(line=>({...JSON.parse(line.slice(line.indexOf('{'))),level:line.split(' ')[0]}));
function request() {
  const req=Readable.from([Buffer.from(privateText)]);
  req.url='/api/voice/stt';req.headers={'content-type':'audio/wav','content-length':String(Buffer.byteLength(privateText)),
    'x-speech-locale':'en-US','x-table-view':'-/4/p1'};
  return req;
}
function voice(port){const value=new CampaignVoice(port);value.observe(token,{status:200,view:{phase:'PLAY',revision:4,seat:'p1'}});return value;}

test('Architect society text refusals log bounded constraint evidence without model text',async()=>{
  const issues=[
    ...['world','era','principles.3','peoples.5','origins.5.life','origins.0.example',
      'communities.5.people','communities.5.life','communities.0.example'].map(field=>
      ({field,reason:'TEXT',constraint:'MAX_LENGTH',actualLength:131072,maxLength:160})),
    ...['principles.0','origins.5.life','origins.0.example','communities.5.life','communities.0.example'].map(field=>
      ({field,reason:'TEXT',constraint:'INCOMPLETE_THOUGHT',actualLength:1,maxLength:160})),
    {field:'communities.0.life',reason:'TEXT',constraint:'INCOMPLETE_THOUGHT',actualLength:140,maxLength:140}
  ];
  const lines=await captured(()=>{
    for(const [i,issue] of issues.entries())operatorLog(i%2?'ERROR':'WARN','ARCHITECT','SOCIETY','INVALID_DATA',
      i%2?'FAILED':'REJECTED',undefined,i%2+1,{...issue,text:privateText,message:privateText,toJSON:()=>privateText});
  });
  assert.deepEqual(rows(lines).map(({field,reason,constraint,actualLength,maxLength})=>
    ({field,reason,constraint,actualLength,maxLength})),issues);
  assert.ok(rows(lines).every(row=>Object.keys(row).every(key=>
    ['time','component','stage','cause','outcome','attempt','field','reason','constraint','actualLength','maxLength','level'].includes(key))));
});

test('Architect society rejects forged or inconsistent text constraint metadata',async()=>{
  const base={field:'communities.0.life',reason:'TEXT',constraint:'MAX_LENGTH',actualLength:141,maxLength:140};
  const invalid=[
    ...[undefined,null,privateText,'141',NaN,Infinity,-1,0,1.5,131073,Number.MAX_SAFE_INTEGER,141n,
      {valueOf:()=>141,toJSON:()=>privateText}].map(actualLength=>({...base,actualLength})),
    ...[undefined,null,privateText,'140',NaN,Infinity,-1,0,1.5,161,Number.MAX_SAFE_INTEGER,140n,
      {valueOf:()=>140,toJSON:()=>privateText}].map(maxLength=>({...base,maxLength})),
    ...[undefined,null,privateText,'MAX_LENGTH '+privateText,{},['MAX_LENGTH']].map(constraint=>({...base,constraint})),
    {...base,actualLength:140},{...base,actualLength:139},
    {...base,constraint:'INCOMPLETE_THOUGHT'},
    ...['setting','sources','principles','peoples','origins','origins.0','origins.0.id','origins.0.background',
      'communities.0','communities.0.background','communities.0.id','principles.4','peoples.6','origins.6.life',
      'communities.6.life','communities.0.life\n'+privateText,privateText].map(field=>({...base,field})),
    ...['world','era','peoples.0','communities.0.people'].map(field=>
      ({...base,field,constraint:'INCOMPLETE_THOUGHT',actualLength:140})),
    Object.assign(Object.create({constraint:'MAX_LENGTH',actualLength:141,maxLength:140}),{field:base.field,reason:'TEXT'})
  ];
  const lines=await captured(()=>{
    for(const issue of invalid)operatorLog('WARN','ARCHITECT','SOCIETY','INVALID_DATA','REJECTED',undefined,1,issue);
  });
  assert.equal(rows(lines).length,invalid.length);
  assert.ok(rows(lines).every(row=>!['constraint','actualLength','maxLength'].some(key=>Object.hasOwn(row,key))));
});

test('constraint evidence leaves other operator branches and non-text society reasons unchanged',async()=>{
  const issue={field:'communities.0.life',reason:'TEXT',constraint:'MAX_LENGTH',actualLength:141,maxLength:140,text:privateText};
  const lines=await captured(()=>{
    operatorLog('WARN','ARCHITECT','PLAN','INVALID_DATA','REJECTED',undefined,1,issue);
    operatorLog('WARN','CAMPAIGN','SOCIETY','INVALID_DATA','REJECTED',undefined,1,issue);
    operatorLog('INFO','ARCHITECT','SOCIETY','NONE','COMPLETED',200,1,issue);
    for(const reason of ['LANGUAGE','COUNT','DUPLICATE','SHAPE','REFERENCE','BACKGROUND',privateText])
      operatorLog('WARN','ARCHITECT','SOCIETY','INVALID_DATA','REJECTED',undefined,1,{...issue,reason});
  });
  const result=rows(lines);
  assert.equal(result.length,10);
  assert.ok(result.every(row=>!['constraint','actualLength','maxLength'].some(key=>Object.hasOwn(row,key))));
  assert.ok(result.slice(0,2).every(row=>!Object.hasOwn(row,'field')&&!Object.hasOwn(row,'reason')));
  assert.deepEqual(result.slice(2,9).map(row=>row.reason),['TEXT','LANGUAGE','COUNT','DUPLICATE','SHAPE','REFERENCE','BACKGROUND']);
  assert.ok(!Object.hasOwn(result[9],'field')&&!Object.hasOwn(result[9],'reason'));
});

test('society evidence snapshots validated fields before serialization and never invokes issue toJSON',async()=>{
  let fields=0,reasons=0,serialized=0;
  const issue={get field(){return fields++?'communities.0.life '+privateText:'communities.0.life';},
    get reason(){return reasons++?privateText:'TEXT';},constraint:'MAX_LENGTH',actualLength:141,maxLength:140,
    toJSON(){serialized++;return privateText;}};
  const lines=await captured(()=>operatorLog('WARN','ARCHITECT','SOCIETY','INVALID_DATA','REJECTED',undefined,1,issue));
  assert.equal(fields,1);
  assert.equal(reasons,1);
  assert.equal(serialized,0);
  assert.deepEqual(rows(lines).map(({field,reason,constraint,actualLength,maxLength})=>
    ({field,reason,constraint,actualLength,maxLength})),
    [{field:'communities.0.life',reason:'TEXT',constraint:'MAX_LENGTH',actualLength:141,maxLength:140}]);
});

test('safe sink rejects private enum-looking errors and logging failure preserves success and failure',async()=>{
  const lines=await captured(async()=>{
    operatorLog('ERROR','LAN','REQUEST',privateText,'FAILED');
    reportCampaign(privateText+'\nCAMPAIGN_FAILURE reason=DATABASE lastRole=GM '+privateText,{});
    await assert.rejects(loggedOperation('STT','REQUEST',async()=>{throw Error(privateText);}));
  });
  assert.deepEqual(rows(lines).map(row=>row.cause),['NONE','UNKNOWN']);
  const previous=console.error;console.error=()=>{throw Error(privateText);};
  try {
    assert.deepEqual(await loggedOperation('CAMPAIGN','PROCESS',async()=>({status:200,view:{}})),{status:200,view:{}});
    reportCampaign('CAMPAIGN_FAILURE reason=DATABASE lastRole=GM',{});
    const error=operatorError(503,'STORAGE');
    await assert.rejects(loggedOperation('CAMPAIGN','PROCESS',async()=>{throw error;}),value=>value===error);
  } finally {console.error=previous;}
});

test('real speech worker preserves nonretryable 4xx, logs malformed responses, releases busy state and recovers',async t=>{
  let status=200,body=JSON.stringify({local:true,text:privateText}),calls=0;
  const worker=createServer(async(req,res)=>{for await(const _ of req){}calls++;res.writeHead(status,{'content-type':'application/json','content-length':Buffer.byteLength(body)});res.end(body);});
  worker.listen(0,'127.0.0.1');await once(worker,'listening');
  t.after(()=>{worker.close();worker.closeAllConnections();});
  const bridge=voice(worker.address().port), signal=new AbortController().signal;
  const lines=await captured(async()=>{
    for(const code of [400,401,403,409,413,422,429]) {status=code;await assert.rejects(bridge.request(token,request(),signal),{status:code});}
    status=503;await assert.rejects(bridge.request(token,request(),signal),{status:503});
    status=200;body='{'+privateText;await assert.rejects(bridge.request(token,request(),signal),{status:503});
    body=JSON.stringify({local:false,text:privateText});await assert.rejects(bridge.request(token,request(),signal),{status:503});
    body=JSON.stringify({local:true,text:privateText});assert.equal(JSON.parse((await bridge.request(token,request(),signal))[0]).text,privateText);
  });
  assert.equal(calls,11,'LAN must never retry rejected audio');
  const result=rows(lines).filter(row=>row.outcome!=='STARTED');
  assert.ok(result.slice(0,7).every(row=>row.level==='WARN'&&row.cause==='UPSTREAM_4XX'));
  assert.deepEqual(result.slice(7).map(row=>[row.level,row.cause]),[['ERROR','UPSTREAM_5XX'],['ERROR','PARSE'],['ERROR','INVALID_DATA'],['INFO','NONE']]);
});

test('real refused port, cancellation and timeout retain distinct terminal causes',async t=>{
  const worker=createServer(async(req,res)=>{for await(const _ of req){};});
  worker.listen(0,'127.0.0.1');await once(worker,'listening');
  const port=worker.address().port;
  const lines=await captured(async()=>{
    const bridge=voice(port),cancel=new AbortController();
    const pending=bridge.request(token,request(),cancel.signal);setTimeout(()=>cancel.abort(),20);
    await assert.rejects(pending,{status:503});
    await assert.rejects(bridge.request(token,request(),AbortSignal.timeout(20)),{status:503});
    worker.closeAllConnections();await new Promise(resolve=>worker.close(resolve));
    const unused=createServer();unused.listen(0,'127.0.0.1');await once(unused,'listening');
    const refused=unused.address().port;await new Promise(resolve=>unused.close(resolve));
    await assert.rejects(voice(refused).request(token,request(),new AbortController().signal),{status:503});
  });
  t.after(()=>{worker.close();worker.closeAllConnections();});
  assert.deepEqual(rows(lines).filter(row=>row.outcome!=='STARTED').map(row=>[row.level,row.cause]),
    [['INFO','CANCELLED'],['ERROR','TIMEOUT'],['ERROR','OFFLINE']]);
});

test('Architect invalid input and real loopback provider refusal finish safely; provider retries stay bounded',async()=>{
  const worker=createServer();worker.listen(0,'127.0.0.1');await once(worker,'listening');
  const port=worker.address().port;await new Promise(resolve=>worker.close(resolve));
  const prepare=createArchitect({classes:['MONK'],vocabulary:()=>({}),env:{AETHERION_AI_PORT:String(port)}});
  const signal=new AbortController().signal;
  const lines=await captured(async()=>{
    await assert.rejects(prepare(token,Buffer.from('{'+privateText),signal),{status:400});
    await assert.rejects(prepare(token,Buffer.from(JSON.stringify({premise:privateText,locale:'EN',original:true})),signal),{status:503});
  });
  assert.ok(rows(lines).some(row=>row.component==='ARCHITECT'&&row.stage==='REQUEST'&&row.cause==='OFFLINE'&&row.level==='ERROR'));
  assert.ok(rows(lines).some(row=>row.stage==='UPSTREAM'&&row.cause==='OFFLINE'&&row.level==='WARN'));
});

test('real one-shot and framed children distinguish JVM refusal, death, timeout and bad protocol; logger is not an input surface',async()=>{
  const home=await mkdtemp(join(tmpdir(),'aetherion-operator-log-'));await mkdir(join(home,'bin'));
  const script=join(home,'bin/server-app'),bytes=Buffer.from(privateText);
  const lines=await captured(async()=>{
    const run=campaignRunner(home,process.env,{timeout:1000,output:1024});
    await writeFile(script,'cat > /dev/null\necho \'{"status":503,"view":null}\'\n');
    assert.equal((await run(home,bytes)).status,503);
    await writeFile(script,'cat > /dev/null\nexit 7\n');await assert.rejects(run(home,bytes),{status:503});
    await writeFile(script,'cat > /dev/null\necho '+privateText+'\n');await assert.rejects(run(home,bytes),{status:503});
    await writeFile(script,'cat > /dev/null\nexec /bin/sleep 1\n');
    await assert.rejects(campaignRunner(home,process.env,{timeout:20,output:1024})(home,bytes),{status:503});
    await writeFile(script,'exec node "$PWD/worker.mjs"\n');
    for(const mode of ['refuse','exit','protocol','timeout']) {
      await writeFile(join(home,'worker.mjs'),`process.stdin.once('data',packet=>{${mode==='exit'?"process.exit(7)":mode==='timeout'?"setInterval(()=>{},1000)":mode==='protocol'?"process.stdout.write('private-noise')":`const body=Buffer.from('{"status":503,"view":null}'),head=Buffer.alloc(8);packet.copy(head,0,0,4);head.writeInt32BE(body.length,4);process.stdout.write(Buffer.concat([head,body]));`}});process.stdin.resume();`);
      const stream=campaignStreamRunner(home,process.env,{...campaignLimits,timeout:300,shutdown:20});
      try {if(mode==='refuse')assert.equal((await stream(home,bytes)).status,503);else await assert.rejects(stream(home,bytes),{status:503});}
      finally {await stream.close();}
    }
  });
  const outcomes=rows(lines).filter(row=>row.component==='CAMPAIGN'&&row.outcome==='FAILED');
  assert.deepEqual(outcomes.map(row=>row.cause),['JVM_503','CHILD_EXIT','CHILD_PROTOCOL','TIMEOUT','JVM_503','CHILD_EXIT','CHILD_PROTOCOL','TIMEOUT']);
  assert.ok(outcomes.every(row=>row.level==='ERROR'));
  assert.equal(failureCause(Error('CAMPAIGN_FAILURE reason=DATABASE lastRole=GM')),'UNKNOWN');
});

test('release bundle explicitly includes the runtime logger imported by packaged handlers',async()=>{
  const script=await readFile(new URL('../release/build-bundle.py',import.meta.url),'utf8');
  assert.match(script,/'operator-log\.mjs'/);
});

test('recovered inference exposes only consistent call and retry counters to the operator',async()=>{
  const sample = 'STORY_METRICS role=GM calls=2 transportRetries=1 ms=81123 completed=true input=12 output=23';
  const plain = sample.replace('calls=2 transportRetries=1','calls=1 transportRetries=0');
  const failed = sample.replace('true input=12 output=23','false input=null output=null');
  const body = [plain,sample,failed,sample.replace('calls=2','calls=1'),sample.replace('calls=2','calls=3'),
    sample.replace('Retries=1','Retries=0'),sample+' '+privateText,sample.replace('GM',token)].join('\n');
  const lines = await captured(()=>reportCampaign(body,{AETHERION_STORY_METRICS:'1'}));
  assert.deepEqual(lines,[plain,sample,failed].map(line=>'INFO '+line));
  assert.deepEqual(await captured(()=>reportCampaign(body,{})),[]);
});

test('optimizer receipt reports accepted scope separately from a successful solver transport',async()=>{
  const accepted='component=optimizer scope=ARCHITECT reason=IMPROVED candidates=26 selected=6';
  const unchanged='component=optimizer scope=GM reason=UNCHANGED candidates=3 selected=2';
  const rejected='component=optimizer scope=NARRATION reason=NO_SOLUTION_AVAILABLE candidates=8 selected=0';
  const cleanup='component=portfolio_solver stage=cleanup reason=CLEANUP_FAILED outcome=unavailable';
  const failed='component=portfolio_solver stage=solve reason=DEADLINE outcome=unavailable';
  const body=['INFO: '+accepted,'INFO: '+unchanged,'WARNING: '+rejected,'WARNING: '+failed,'SEVERE: '+cleanup,
    'INFO: '+accepted+' '+privateText,'INFO: '+accepted.replace('ARCHITECT',token),
    'INFO: '+accepted.replace('selected=6','selected=45'),'INFO: '+accepted.replace('26','5'),
    'INFO: component=portfolio_solver stage=solve reason=OPTIMAL outcome=candidate_returned'].join('\n');
  assert.deepEqual(await captured(()=>reportCampaign(body,{AETHERION_STORY_METRICS:'1'})),
    ['INFO '+accepted,'INFO '+unchanged,'WARN '+rejected,'WARN '+failed,'ERROR '+cleanup]);
  assert.deepEqual(await captured(()=>reportCampaign(body,{})),['WARN '+rejected,'WARN '+failed,'ERROR '+cleanup]);
});

test('corrupt saved rolls reach the operator as a closed failure without recording faces',async()=>{
  const message='CAMPAIGN_FAILURE reason=DICE_REPLAY lastRole=NONE';
  const lines=await captured(()=>reportCampaign([message,message+' '+privateText,message+' face=4'].join('\n'),{}));
  assert.deepEqual(lines,['ERROR '+message]);
});
