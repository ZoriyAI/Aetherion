import test from 'node:test';
import assert from 'node:assert/strict';
import {createArchitect} from './world-architect.mjs';
import {createWorldVariation,worldVariationGuide} from './world-variety.mjs';

const token='a'.repeat(64),otherToken='b'.repeat(64);
const creationId='1bc44e53-1f84-4786-a8fe-8d039e751d36';
const nextId='606bf852-29e6-4b17-8516-a4100c6a944b';
const premise='Our peaceful cloud city. No war. Rainwater belongs to everyone.';
const request=(extra={})=>Buffer.from(JSON.stringify({premise,locale:'EN',original:true,...extra}));
const finish=value=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
const society=()=>({world:'Cloud city',era:'Open era',
  principles:['Residents share rainwater through covered cisterns.'],
  peoples:['Terrace resident','Canal resident','Garden resident'],
  origins:[
    {life:'A hero may study old weather records with an archivist.',example:'Try History when comparing weather records.',background:'SAGE'},
    {life:'A hero may have practised moving quietly beside canals.',example:'Try Stealth when passing a quiet yard.',background:'CRIMINAL'},
    {life:'A hero may have studied local ceremonial traditions.',example:'Try Religion when examining a ritual.',background:'ACOLYTE'},
  ]});
const proposal=()=>({roles:{BARD:{title:'Terrace singer',path:'Shared verses',
  hook:'A performer studies local songs and may inspire companions with practiced music.'}},
  names:{ATHLETICS:'Rope climbing',STEALTH:'Quiet crossing'}});
const lines={ATHLETICS:'Fingers tighten around a wet rope above the cistern.',
  STEALTH:'Soft boots pass across the felt laid over wooden bridges.'};

function probe({appearances=false,failLines=false,abortLines,failWorld=false,worldFactory=society}={}) {
  const calls=[];
  let fail=failLines,abort=abortLines,bad=failWorld;
  const run=createArchitect({classes:['BARD'],
    vocabulary:()=>({classBARD:'Bard',ATHLETICS:'Athletics',STEALTH:'Stealth'}),
    classGuide:()=>({identity:'A performer who inspires companions.',play:'Perform and help.',terms:[]}),
    includeAppearances:appearances,env:{AETHERION_WORLD_SOURCES:'off'},
    fetcher:async(_url,init)=>{
      const payload=JSON.parse(init.body),data=JSON.parse(payload.messages[1].content);
      const fields=payload.response_format.json_schema.schema.properties;
      const stage=fields.setting?'world':fields.corrections?'review':fields.roles?'roles':'appearance';
      calls.push({stage,data,payload});
      if(stage==='world')return finish(bad?{}:{setting:worldFactory(),sources:[]});
      if(stage==='review')return finish({corrections:[]});
      if(stage==='roles')return finish(proposal());
      if(abort) {const controller=abort;abort=undefined;controller.abort();init.signal.throwIfAborted();}
      return finish(Object.fromEntries(Object.keys(fields).map(key=>[key,fail?'?':lines[key]])));
    }});
  return {calls,run:(extra={},who=token,signal=new AbortController().signal)=>run(who,request(extra),signal),
    recover:()=>{fail=false;bad=false;}};
}

test('creative impulse is fresh, stateless and contains only abstract design questions',()=>{
  const first=createWorldVariation(),second=createWorldVariation();
  assert.deepEqual(Object.keys(first),['impulse','focusOrder']);
  assert.match(first.impulse,/^[0-9a-f]{32}$/);
  assert.notEqual(first.impulse,second.impulse);
  assert.equal(new Set(first.focusOrder).size,6);
  assert.deepEqual([...first.focusOrder].sort(),[...second.focusOrder].sort());
  assert.match(worldVariationGuide,/exact player anchors/);
  assert.match(worldVariationGuide,/relationships, opportunities/);
  assert.match(worldVariationGuide,/D&D rules/);
});

test('equal custom premises get independent impulses without remembering a successful world',async()=>{
  const {run,calls}=probe();
  const first=await run({creationId});
  const boundary=calls.length;
  const second=await run({creationId});
  const worldCalls=calls.filter(x=>x.stage==='world');
  assert.equal(worldCalls.length,2);
  const impulse=worldCalls.map(x=>x.data.creativeVariation.impulse);
  assert.notEqual(...impulse);
  for(const [i,call] of calls.entries()) {
    assert.equal(call.data.premise,premise,'player anchors are unchanged at every stage');
    assert.equal(call.data.creativeVariation.impulse,impulse[i<boundary?0:1]);
    assert.ok(!JSON.stringify(call.data).includes(impulse[i<boundary?1:0]));
    assert.ok(!Object.keys(call.data).some(key=>/previous|history|fingerprint/i.test(key)));
  }
  assert.ok(worldCalls.every(x=>x.payload.temperature===0.8));
  assert.deepEqual(first,second,'an identical model answer is not compared, cached, rejected or rewritten');
  assert.ok(!JSON.stringify(second).includes(impulse[1]),'private creative guidance is not a protocol field');
});

test('identified interrupted wording keeps its world and impulse on retry, then forgets success',async()=>{
  const p=probe({appearances:true,failLines:true});
  await assert.rejects(p.run({creationId}),{code:'INVALID_WORLD_APPEARANCES'});
  const impulse=p.calls[0].data.creativeVariation.impulse;
  p.recover();
  const boundary=p.calls.length;
  await p.run({creationId});
  assert.deepEqual(p.calls.slice(boundary).map(x=>x.stage),['appearance']);
  assert.ok(p.calls.every(x=>x.data.creativeVariation.impulse===impulse));
  await p.run({creationId});
  const worlds=p.calls.filter(x=>x.stage==='world');
  assert.equal(worlds.length,2);
  assert.notEqual(worlds[1].data.creativeVariation.impulse,impulse);
});

test('a successful world contributes no private text to any later world prompt',async()=>{
  let first=true;
  const marker='Private alder workshop';
  const p=probe({worldFactory:()=>({...society(),world:first?marker:'Cloud city'})});
  assert.equal((await p.run({creationId})).worldTerms.setting.world,marker);
  first=false;
  const boundary=p.calls.length;
  await p.run({creationId:nextId});
  for(const call of p.calls.slice(boundary))assert.ok(!JSON.stringify(call.payload).includes(marker));
});

for(const [name,extra,who] of [
  ['new creation identity',{creationId:nextId},token],
  ['new browser',{creationId},otherToken],
  ['changed premise',{creationId,premise:'Our peaceful cloud garden. No war.'},token],
  ['legacy request without identity',{},token],
])test(name+' cannot resume another unfinished world',async()=>{
  const p=probe({appearances:true,failLines:true});
  await assert.rejects(p.run({creationId}),{code:'INVALID_WORLD_APPEARANCES'});
  const impulse=p.calls[0].data.creativeVariation.impulse;
  p.recover();
  await p.run(extra,who);
  const worlds=p.calls.filter(x=>x.stage==='world');
  assert.equal(worlds.length,2);
  assert.notEqual(worlds[1].data.creativeVariation.impulse,impulse);
});

test('failed legacy generation retains no world even when the next premise is equal',async()=>{
  const p=probe({appearances:true,failLines:true});
  await assert.rejects(p.run(),{code:'INVALID_WORLD_APPEARANCES'});
  p.recover();
  await p.run();
  assert.equal(p.calls.filter(x=>x.stage==='world').length,2);
});

test('an abort during identified final wording can resume without new world entropy',async()=>{
  const controller=new AbortController();
  const p=probe({appearances:true,abortLines:controller});
  await assert.rejects(p.run({creationId},token,controller.signal),{name:'AbortError'});
  const boundary=p.calls.length,impulse=p.calls[0].data.creativeVariation.impulse;
  await p.run({creationId});
  assert.deepEqual(p.calls.slice(boundary).map(x=>x.stage),['appearance']);
  assert.ok(p.calls.every(x=>x.data.creativeVariation.impulse===impulse));
});

test('invalid or pre-aborted requests do not call the model; capacity is released',async()=>{
  const p=probe();
  for(const id of [null,'',12,{},'1bc44e53-1f84-1786-a8fe-8d039e751d36','../../world'])
    await assert.rejects(p.run({creationId:id}),{status:400});
  const controller=new AbortController();controller.abort();
  await assert.rejects(p.run({creationId},token,controller.signal),{name:'AbortError'});
  assert.equal(p.calls.length,0);
  assert.equal((await p.run({creationId})).mode,'model');
});

test('failed society validation uses one impulse within a request and fresh entropy on the next',async()=>{
  const p=probe({failWorld:true});
  await assert.rejects(p.run({creationId}),{code:'INVALID_WORLD_SETTING'});
  assert.equal(p.calls.length,2);
  assert.deepEqual(p.calls[0].data.creativeVariation,p.calls[1].data.creativeVariation);
  p.recover();
  await p.run({creationId});
  assert.notEqual(p.calls[2].data.creativeVariation.impulse,p.calls[0].data.creativeVariation.impulse);
});
