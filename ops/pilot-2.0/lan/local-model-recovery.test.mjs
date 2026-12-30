import test from 'node:test';
import assert from 'node:assert/strict';
import {createArchitect} from './world-architect.mjs';

const token='a'.repeat(64),model='test-local-model';
const payload=Buffer.from(JSON.stringify({premise:'A test settlement',locale:'EN',original:true}));
const finish=value=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
const proposal=()=>({roles:{BARD:{title:'Terrace singer',path:'Shared verses',hook:'A performer studies local songs.'}},names:{}});
const society=()=>({world:'Cloud city',era:'Open era',principles:['Residents share rainwater through covered cisterns.'],
  peoples:['Terrace resident'],origins:[{life:'A hero may study old weather records with an archivist.',
    example:'Try History when comparing weather records.',background:'SAGE'}]});
const environment=extra=>({AETHERION_WORLD_SOURCES:'off',AETHERION_AI_MODEL:model,AETHERION_AI_PORT:'32123',...extra});
const prepare=(fetcher,env={},classGuide)=>createArchitect({classes:['BARD'],vocabulary:()=>({}),fetcher,env:environment(env),classGuide});

test('enabled recovery resumes the interrupted hero POST without repeating a completed society',async()=>{
  let societies=0,heroes=0,probes=0;const bodies=[];
  const run=prepare(async(url,init)=>{
    assert.equal(new URL(url).origin,'http://127.0.0.1:32123');
    if(init.method==='GET') {probes++;assert.equal(new URL(url).pathname,'/v1/models');assert.equal(init.body,undefined);
      return Response.json({data:[{id:model}]});}
    const request=JSON.parse(init.body),fields=request.response_format.json_schema.schema.properties;
    if(fields.setting) {societies++;return finish({setting:society(),sources:[]});}
    if(fields.corrections)return finish({corrections:[]});
    heroes++;bodies.push(init.body);return heroes===1?new Response(null,{status:503}):finish(proposal());
  },{AETHERION_MODEL_RECOVERY_MS:'1000'},()=>({identity:'A performer who inspires companions.',play:'Perform and help.',terms:[]}));
  assert.equal((await run(token,payload,new AbortController().signal)).mode,'model');
  assert.equal(societies,1);assert.equal(heroes,2);assert.equal(probes,2);assert.equal(bodies[0],bodies[1]);
});

test('transport recovery does not double the semantic correction dispatch callback',async()=>{
  let calls=0;const logs=[],previous=console.error;console.error=line=>logs.push(line);
  const run=prepare(async(_url,init)=>{
    if(init.method==='GET')return Response.json({data:[{id:model}]});
    calls++;
    if(calls===1) {const invalid=proposal();invalid.roles.BARD.path='Bad甲';return finish(invalid);}
    if(calls===2)return new Response(null,{status:503});
    return finish({roles:{BARD:{path:'Shared verses'}},names:{}});
  },{AETHERION_MODEL_RECOVERY_MS:'1000'});
  try {assert.equal((await run(token,payload,new AbortController().signal)).mode,'model');}
  finally {console.error=previous;}
  const events=logs.filter(x=>x.includes(' OPERATOR ')).map(x=>JSON.parse(x.slice(x.indexOf('{'))));
  assert.equal(calls,3);assert.equal(events.filter(x=>x.stage==='PROPOSAL'&&x.outcome==='RETRY').length,1);
});

for(const enabled of [undefined,'0'])test('absent or zero recovery retains one failed POST '+enabled,async()=>{
  let calls=0;const run=prepare(async()=>{calls++;return new Response(null,{status:503});},
    enabled===undefined?{}:{AETHERION_MODEL_RECOVERY_MS:enabled});
  await assert.rejects(run(token,payload,new AbortController().signal),{status:503});assert.equal(calls,1);
});

const {createLocalModelRecovery,modelRecoveryWindow,readLocalModelJson}=await import('./local-model-recovery.mjs');
const config={port:32123,model};
const init=signal=>({method:'POST',redirect:'error',headers:{'content-type':'application/json',authorization:'Bearer test-key'},
  body:JSON.stringify({model,messages:[{role:'user',content:'private-test-only'}]}),signal});
const read=(response,signal)=>readLocalModelJson(response,131072,signal);
const make=(fetcher,ms='1000')=>createLocalModelRecovery({env:{AETHERION_MODEL_RECOVERY_MS:ms},fetcher});
const offline=code=>new TypeError('redacted',{cause:{code}});

for(const value of [undefined,'0','1','90000','120000'])test('recovery window accepts exact bound '+value,()=>{
  assert.equal(modelRecoveryWindow(value===undefined?{}:{AETHERION_MODEL_RECOVERY_MS:value}),Number(value??0));
});
for(const value of ['', '-1','120001','1.5','1e3',' 90','Infinity','01'])test('recovery window rejects invalid config '+JSON.stringify(value),()=>{
  assert.throws(()=>modelRecoveryWindow({AETHERION_MODEL_RECOVERY_MS:value}),/BAD_MODEL_RECOVERY/);
});

for(const status of [500,502,503,504])test('one transport recovery for POST status '+status,async()=>{
  const requests=[];const signal=new AbortController().signal;
  const recovery=make(async(url,options)=>{
    requests.push({url,...options});
    if(options.method==='GET')return Response.json({data:[{id:model}]});
    return requests.length===1?new Response(null,{status}):Response.json({ready:true});
  });
  assert.deepEqual(await recovery.post(config,init(signal),r=>read(r,signal)),{ready:true});
  assert.equal(requests.length,4);assert.equal(requests[0].body,requests[3].body);
  assert.equal(requests[1].url,'http://127.0.0.1:32123/v1/models');
  assert.equal(requests[1].headers.authorization,'Bearer test-key');
  assert.equal(requests[1].body,undefined);assert.equal(requests[1].redirect,'error');
  assert.ok(!JSON.stringify(requests[1]).includes('private-test-only'));
});

for(const code of ['ECONNREFUSED','ECONNRESET','EPIPE','UND_ERR_SOCKET'])test('confirmed network '+code+' may recover once',async()=>{
  let posts=0;const signal=new AbortController().signal;
  const recovery=make(async(_url,options)=>{
    if(options.method==='GET')return Response.json({data:[{id:model}]});
    if(++posts===1)throw offline(code);
    return Response.json({ready:true});
  });
  assert.deepEqual(await recovery.post(config,init(signal),r=>read(r,signal)),{ready:true});assert.equal(posts,2);
});

for(const status of [400,401,403,404,408,429,501,505])test('non-transient POST '+status+' never probes or repeats',async()=>{
  let calls=0;const signal=new AbortController().signal;
  const recovery=make(async()=>{calls++;return new Response(null,{status});});
  await assert.rejects(recovery.post(config,init(signal),r=>read(r,signal)));assert.equal(calls,1);
});

for(const failure of [()=>new TypeError('fetch failed'),()=>new SyntaxError('invalid'),()=>new DOMException('cancelled','AbortError')])
  test('unconfirmed failure is not a model restart '+failure().name,async()=>{
    let calls=0;const signal=new AbortController().signal;
    const recovery=make(async()=>{calls++;throw failure();});
    await assert.rejects(recovery.post(config,init(signal),r=>read(r,signal)));assert.equal(calls,1);
  });

for(const response of [()=>new Response('broken',{headers:{'content-type':'application/json'}}),
  ()=>new Response('{}',{headers:{'content-type':'text/html'}}),
  ()=>new Response('x'.repeat(131073),{headers:{'content-type':'application/json'}})])
  test('invalid successful POST is not transport-retried '+response().headers.get('content-type'),async()=>{
    let calls=0;const signal=new AbortController().signal;
    const recovery=make(async()=>{calls++;return response();});
    await assert.rejects(recovery.post(config,init(signal),r=>read(r,signal)));assert.equal(calls,1);
  });

test('one recovery budget is shared across every local request in the preparation',async()=>{
  let posts=0,probes=0;const signal=new AbortController().signal;
  const recovery=make(async(_url,options)=>{
    if(options.method==='GET') {probes++;return Response.json({data:[{id:model}]});}
    posts++;return posts===2?Response.json({ready:true}):new Response(null,{status:503});
  });
  await recovery.post(config,init(signal),r=>read(r,signal));
  await assert.rejects(recovery.post(config,init(signal),r=>read(r,signal)));
  assert.equal(posts,3);assert.equal(probes,2);
});

test('second interrupted POST terminates without another readiness loop',async()=>{
  let posts=0,probes=0;const signal=new AbortController().signal;
  const recovery=make(async(_url,options)=>{
    if(options.method==='GET') {probes++;return Response.json({data:[{id:model}]});}
    posts++;return new Response(null,{status:503});
  });
  await assert.rejects(recovery.post(config,init(signal),r=>read(r,signal)));
  assert.equal(posts,2);assert.equal(probes,2);
});

for(const result of [()=>Response.json({data:[{id:'wrong-model'}]}),()=>Response.json({data:[]})])
  test('a different or absent model never authorizes a POST replay',async()=>{
    let posts=0;const signal=new AbortController().signal;
    const recovery=make(async(_url,options)=>{
      if(options.method==='GET')return result();posts++;return new Response(null,{status:503});
    },'20');
    await assert.rejects(recovery.post(config,init(signal),r=>read(r,signal)),{name:'TimeoutError'});assert.equal(posts,1);
  });

for(const result of [()=>Response.json({models:[model]}),()=>new Response('not-json',{headers:{'content-type':'application/json'}}),
  ()=>new Response('x'.repeat(32769),{headers:{'content-type':'application/json'}}),()=>new Response(null,{status:401})])
  test('invalid or unauthorized readiness response fails closed without replay',async()=>{
    let posts=0,probes=0;const signal=new AbortController().signal;
    const recovery=make(async(_url,options)=>{
      if(options.method==='GET') {probes++;return result();}posts++;return new Response(null,{status:503});
    });
    await assert.rejects(recovery.post(config,init(signal),r=>read(r,signal)));assert.equal(posts,1);assert.equal(probes,1);
  });

test('readiness may pass through transient failure and another model before the exact model arrives',async()=>{
  let posts=0,probes=0;const signal=new AbortController().signal;
  const recovery=make(async(_url,options)=>{
    if(options.method==='GET') {
      probes++;return probes===1?new Response(null,{status:503}):Response.json({data:[{id:probes===2?'other':model}]});
    }
    return ++posts===1?new Response(null,{status:503}):Response.json({ready:true});
  });
  await recovery.post(config,init(signal),r=>read(r,signal));assert.equal(posts,2);assert.equal(probes,4);
});

test('stale exact readiness followed by unavailable must recover through two fresh exact probes',async()=>{
  let posts=0,probes=0;const signal=new AbortController().signal,events=[];
  const recovery=make(async(_url,options)=>{
    events.push(options.method);
    if(options.method==='GET') {
      probes++;
      return probes===2?new Response(null,{status:503}):Response.json({data:[{id:model}]});
    }
    return ++posts===1?new Response(null,{status:503}):Response.json({ready:true});
  });
  assert.deepEqual(await recovery.post(config,init(signal),r=>read(r,signal)),{ready:true});
  assert.equal(posts,2);assert.equal(probes,4);
  assert.deepEqual(events,['POST','GET','GET','GET','GET','POST']);
});

test('caller cancellation during confirmation delay prevents the second probe and POST replay',async()=>{
  let posts=0,probes=0;const controller=new AbortController(),reason=new DOMException('test cancellation','AbortError');
  const recovery=make(async(_url,options)=>{
    if(options.method==='GET') {
      probes++;setTimeout(()=>controller.abort(reason),5);return Response.json({data:[{id:model}]});
    }
    posts++;return new Response(null,{status:503});
  });
  await assert.rejects(recovery.post(config,init(controller.signal),r=>read(r,controller.signal)),error=>error===reason);
  assert.equal(posts,1);assert.equal(probes,1);
});

test('confirmation shares the original recovery budget instead of starting a new window',async()=>{
  let posts=0,probes=0;const signal=new AbortController().signal;
  const recovery=make(async(_url,options)=>{
    if(options.method==='GET') {
      probes++;await new Promise(resolve=>setTimeout(resolve,65));return Response.json({data:[{id:model}]});
    }
    posts++;return new Response(null,{status:503});
  },'80');
  await assert.rejects(recovery.post(config,init(signal),r=>read(r,signal)),{name:'TimeoutError'});
  assert.equal(posts,1);assert.equal(probes,1);
});

test('caller cancellation during readiness prevents retry even if GET ignores AbortSignal',async()=>{
  let posts=0,probes=0,late;const controller=new AbortController(),reason=new DOMException('test cancellation','AbortError');
  const recovery=make(async(_url,options)=>{
    if(options.method==='GET') {probes++;queueMicrotask(()=>controller.abort(reason));return new Promise(resolve=>{late=resolve;});}
    posts++;return new Response(null,{status:503});
  });
  await assert.rejects(recovery.post(config,init(controller.signal),r=>read(r,controller.signal)),error=>error===reason);
  let closed=0;late(new Response(new ReadableStream({cancel(){closed++;}})));await new Promise(resolve=>setImmediate(resolve));
  assert.equal(posts,1);assert.equal(probes,1);assert.equal(closed,1);
});

test('original deadline bounds recovery and an ignored late POST cannot start a probe',async()=>{
  let calls=0,late;const controller=new AbortController(),reason=new DOMException('test deadline','TimeoutError');
  const recovery=make(async()=>{calls++;queueMicrotask(()=>controller.abort(reason));return new Promise(resolve=>{late=resolve;});});
  await assert.rejects(recovery.post(config,init(controller.signal),r=>read(r,controller.signal)),error=>error===reason);
  let closed=0;late(new Response(new ReadableStream({cancel(){closed++;}})));await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,1);assert.equal(closed,1);
});

test('readiness timeout also bounds an adapter which ignores abort',async()=>{
  let posts=0;const signal=new AbortController().signal;
  const recovery=make(async(_url,options)=>{
    if(options.method==='GET')return new Promise(()=>{});posts++;return new Response(null,{status:503});
  },'20');
  await assert.rejects(recovery.post(config,init(signal),r=>read(r,signal)),{name:'TimeoutError'});assert.equal(posts,1);
});

test('body reader cancellation releases the lock on caller abort',async()=>{
  const controller=new AbortController();let cancelled=0;
  const response=new Response(new ReadableStream({pull(){controller.abort();},cancel(){cancelled++;}}),
    {headers:{'content-type':'application/json'}});
  await assert.rejects(readLocalModelJson(response,64,controller.signal));
  assert.equal(cancelled,1);assert.equal(response.body.locked,false);
});

test('a confirmed socket break while reading the POST body may recover once',async()=>{
  let posts=0,probes=0,broken;const signal=new AbortController().signal;
  const recovery=make(async(_url,options)=>{
    if(options.method==='GET') {probes++;return Response.json({data:[{id:model}]});}
    if(++posts===1) {
      broken=new Response(new ReadableStream({start(controller){controller.error(offline('UND_ERR_SOCKET'));}}),
        {headers:{'content-type':'application/json'}});return broken;
    }
    return Response.json({ready:true});
  });
  assert.deepEqual(await recovery.post(config,init(signal),r=>read(r,signal)),{ready:true});
  assert.equal(posts,2);assert.equal(probes,2);assert.equal(broken.body.locked,false);
});

test('another preparation gets its own single budget without sharing state between worlds',async()=>{
  let posts=0,probes=0;
  const run=prepare(async(_url,options)=>{
    if(options.method==='GET') {probes++;return Response.json({data:[{id:model}]});}
    return ++posts%2?new Response(null,{status:503}):finish(proposal());
  },{AETHERION_MODEL_RECOVERY_MS:'1000'});
  for(let world=0;world<2;world++)assert.equal((await run(token,payload,new AbortController().signal)).mode,'model');
  assert.equal(posts,4);assert.equal(probes,4);
});
