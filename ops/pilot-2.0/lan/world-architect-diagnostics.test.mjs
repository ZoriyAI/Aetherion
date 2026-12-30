import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createArchitect} from './world-architect.mjs';
const token='a'.repeat(64),privateText='Private test premise never belongs in a log';
const request=Buffer.from(JSON.stringify({premise:privateText,locale:'EN',original:true}));
const finish=value=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
const proposal=()=>({roles:{BARD:{title:'Terrace singer',path:'Shared verses',hook:'A performer studies local songs.'}},names:{}});
const society=()=>({world:'Cloud city',era:'Open era',principles:['Residents share rainwater through covered cisterns.'],
  peoples:['Terrace resident'],origins:[{life:'A hero may study old weather records with an archivist.',
    example:'Try History when comparing weather records.',background:'SAGE'}]});
function prepare(fetcher,withSociety=false,port=8080) {
  return createArchitect({classes:['BARD'],vocabulary:()=>({}),env:{AETHERION_WORLD_SOURCES:'off',AETHERION_AI_PORT:String(port)},fetcher,
    ...(withSociety?{classGuide:()=>({identity:'A performer who inspires companions.',play:'Perform and help.',terms:[]})}:{})});
}
async function capture(action) {
  const lines=[],previous=console.error;console.error=line=>lines.push(line);
  try {await action();} finally {console.error=previous;}
  assert.ok(!lines.join('\n').includes(privateText));
  return lines.filter(line=>line.includes(' OPERATOR ')).map(line=>({...JSON.parse(line.slice(line.indexOf('{'))),level:line.split(' ')[0]}));
}
const retries=(events,stage)=>events.filter(event=>event.stage===stage&&event.outcome==='RETRY');

test('one real upstream HTTP 503 makes one proposal call and reports failure without an invented retry',async t=>{
  let calls=0;
  const worker=createServer(async(req,res)=>{
    for await(const _ of req){}
    calls++;res.writeHead(503);res.end();
  });
  worker.listen(0,'127.0.0.1');await once(worker,'listening');
  t.after(()=>{worker.close();worker.closeAllConnections();});
  const run=prepare(fetch,false,worker.address().port);
  const events=await capture(()=>assert.rejects(run(token,request,new AbortController().signal),{status:503}));
  assert.equal(calls,1);assert.equal(retries(events,'PROPOSAL').length,0);
  assert.ok(events.some(event=>event.stage==='PROPOSAL'&&event.cause==='UPSTREAM_5XX'&&event.outcome==='FAILED'&&event.level==='ERROR'));
});

test('second invalid partial repair reports exactly one real retry and exhausted failure',async()=>{
  let calls=0;const invalid=proposal();invalid.roles.BARD.path='Mixed 山';
  const run=prepare(async()=>finish(++calls===1?invalid:{roles:{BARD:{path:'Still 山'}},names:{}}));
  const events=await capture(()=>assert.rejects(run(token,request,new AbortController().signal),{status:503}));
  assert.equal(calls,2);assert.deepEqual(retries(events,'PROPOSAL').map(event=>event.attempt),[2]);
  assert.ok(events.some(event=>event.stage==='PROPOSAL'&&event.attempt===2&&event.outcome==='FAILED'&&event.level==='ERROR'));
  assert.equal(events.filter(event=>event.outcome==='RECOVERED').length,0);
});

for(const partial of [false,true])test(`successful ${partial?'partial':'structural'} repair records one actual retry and recovery`,async()=>{
  let calls=0;const invalid=proposal();invalid.roles.BARD.path='Mixed 山';
  const run=prepare(async()=>finish(++calls===1?(partial?invalid:{}):(partial?{roles:{BARD:{path:'Shared verses'}},names:{}}:proposal())));
  let result;const events=await capture(async()=>{result=await run(token,request,new AbortController().signal);});
  assert.equal(result.mode,'model');assert.equal(calls,2);
  assert.deepEqual(retries(events,'PROPOSAL').map(event=>event.attempt),[2]);
  assert.ok(events.some(event=>event.stage==='PROPOSAL'&&event.outcome==='RECOVERED'&&event.level==='INFO'));
  assert.ok(!events.some(event=>event.level==='ERROR'));
});

for(const stage of ['PROPOSAL','SOCIETY'])test(`${stage} cancellation never announces a retry and terminates as INFO cancellation`,async()=>{
  let calls=0;const controller=new AbortController();
  const run=prepare(async()=>{calls++;controller.abort();controller.signal.throwIfAborted();},stage==='SOCIETY');
  const events=await capture(()=>assert.rejects(run(token,request,controller.signal),{name:'AbortError'}));
  assert.equal(calls,1);assert.equal(retries(events,stage).length,0);
  assert.ok(events.some(event=>event.stage===stage&&event.outcome==='CANCELLED'&&event.level==='INFO'));
  assert.ok(!events.some(event=>event.cause==='CANCELLED'&&event.level!=='INFO'));
});

test('SOCIETY exhaustion records one retry; a recovered society records its successful second attempt',async()=>{
  for(const recover of [false,true]) {
    let calls=0,worldCalls=0;
    const run=prepare(async(_url,init)=>{
      calls++;const fields=JSON.parse(init.body).response_format.json_schema.schema.properties;
      if(fields.setting)return finish(++worldCalls===1||!recover?{}:{setting:society(),sources:[]});
      return finish(fields.corrections?{corrections:[]}:proposal());
    },true);
    const events=await capture(async()=>{
      if(recover)assert.equal((await run(token,request,new AbortController().signal)).mode,'model');
      else await assert.rejects(run(token,request,new AbortController().signal),{status:503});
    });
    assert.equal(worldCalls,2);assert.deepEqual(retries(events,'SOCIETY').map(event=>event.attempt),[2]);
    assert.equal(calls,recover?4:2);
    assert.ok(events.some(event=>event.stage==='SOCIETY'&&event.outcome===(recover?'RECOVERED':'FAILED')&&event.level===(recover?'INFO':'ERROR')));
  }
});


test('cancellation at the repair boundary makes no second call and emits no dispatch retry',async()=>{
  let calls=0;const controller=new AbortController();
  const invalid=proposal();invalid.roles.BARD.path='Mixed 山';
  const run=prepare(async()=>{calls++;return finish(invalid);});
  const events=await capture(()=>assert.rejects(run(token,request,controller.signal,event=>{
    if(event.stage==='REPAIR')controller.abort();
  }),{name:'AbortError'}));
  assert.equal(calls,1);assert.equal(retries(events,'PROPOSAL').length,0);
  assert.ok(events.some(event=>event.stage==='PROPOSAL'&&event.outcome==='CANCELLED'&&event.level==='INFO'));
});
