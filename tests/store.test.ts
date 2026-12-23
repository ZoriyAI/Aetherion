import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openStore, Fault } from '../src/store.ts';
import type { Config } from '../src/contract.ts';

// Storage/engine acceptance only. These tests must never call an inference service.
const originalEndpoint = process.env.AETHERION_LLM_URL;
before(() => { process.env.AETHERION_LLM_URL = ''; });
after(() => { if (originalEndpoint === undefined) Reflect.deleteProperty(process.env, 'AETHERION_LLM_URL'); else process.env.AETHERION_LLM_URL = originalEndpoint; });
const config:Config={locale:'en-US',scope:'campaign',setting:'fantasy',heroName:'Store QA',archetype:'VANGUARD',tone:'heroic',worldPrompt:'A city of glass beneath a moonlit sky',lines:'',veils:''};
function fixture() {
  const store=openStore(':memory:');
  const identity={campaign_id:randomUUID(),player_id:randomUUID()};
  const request=(type:string,extra:Record<string,unknown>={})=>({type,...identity,turn_id:randomUUID(),state_version:0,action:'',...extra});
  return {store,identity,request};
}

test('duplicate CREATE/TURN returns persisted state before stale-version rejection',async()=>{
  const {store,request}=fixture();
  try {
    const create=request('CREATE',{config});const first=await store.handle(create);
    const again=await store.handle({...create,state_version:-99});
    assert.equal(first.state_version,1);assert.equal(again.result,'duplicate');assert.equal(again.state_version,1);assert.deepEqual(again.view,first.view);
    const turn=request('TURN',{action:'short-rest',state_version:1});const rested=await store.handle(turn);
    assert.equal(rested.state_version,2);assert.equal(rested.view.rules?.hitDice,1);
    const duplicate=await store.handle({...turn,state_version:1});assert.equal(duplicate.result,'duplicate');assert.equal(duplicate.state_version,2);assert.deepEqual(duplicate.view,rested.view);
    const stale=await store.handle(request('TURN',{action:'long-rest',state_version:1}));assert.equal(stale.result,'stale');assert.equal(stale.state_version,2);assert.deepEqual(stale.view,rested.view);
    const resume=await store.handle(request('RESUME'));assert.equal(resume.state_version,2);assert.equal(resume.view.phase,rested.view.phase);assert.ok(['camp','combat'].includes(rested.view.phase)); // The simulation can interrupt rest with an ambush.
  } finally {store.close();}
});

test('pending d20 survives sync, hides result and reveal is exactly once',async()=>{
  const {store,request}=fixture();
  try {
    await store.handle(request('CREATE',{config}));
    const pending=await store.handle(request('TURN',{action:'search',state_version:1}));
    assert.ok(pending.view.pendingRoll);assert.deepEqual(Object.keys(pending.view.pendingRoll).sort(),['bonus','dc','label','purpose']);assert.equal(pending.view.pendingRoll.purpose,'test');assert.equal(pending.view.seed,undefined);
    const recovered=await store.handle(request('RESUME'));assert.equal(recovered.state_version,2);assert.deepEqual(recovered.view.pendingRoll,pending.view.pendingRoll);assert.equal(recovered.view.lastRoll,undefined);
    await assert.rejects(store.handle(request('TURN',{action:'travel:archive',state_version:2})),(error:Error)=>error instanceof Fault&&error.message==='unavailable');
    const reveal=request('TURN',{action:'roll',state_version:2});const rolled=await store.handle(reveal);
    assert.equal(rolled.state_version,3);assert.equal(rolled.view.pendingRoll,undefined);assert.ok(rolled.view.lastRoll);assert.ok(rolled.view.lastRoll.face>=1&&rolled.view.lastRoll.face<=20);
    const duplicate=await store.handle(reveal);assert.equal(duplicate.result,'duplicate');assert.equal(duplicate.state_version,3);assert.deepEqual(duplicate.view.lastRoll,rolled.view.lastRoll);assert.deepEqual(duplicate.view.hero,rolled.view.hero);
  } finally {store.close();}
});

test('malformed UUIDs, unknown campaign and another owner cannot access or mutate save',async()=>{
  const {store,request}=fixture();
  try {
    const created=await store.handle(request('CREATE',{config}));
    for(const key of ['campaign_id','player_id','turn_id'])await assert.rejects(store.handle(request('RESUME',{[key]:'not-a-uuid'})),(error:Error)=>error instanceof Fault&&error.message==='invalid');
    await assert.rejects(store.handle(request('RESUME',{campaign_id:randomUUID()})),(error:Error)=>error instanceof Fault&&error.message==='missing');
    await assert.rejects(store.handle(request('TURN',{player_id:randomUUID(),action:'short-rest',state_version:1})),(error:Error)=>error instanceof Fault&&error.message==='missing');
    const recovered=await store.handle(request('RESUME'));assert.equal(recovered.state_version,1);assert.deepEqual(recovered.view,created.view);
  } finally {store.close();}
});

test('racing asynchronous intents based on one version commit one rest only',async()=>{
  const {store,request}=fixture();
  try {
    await store.handle(request('CREATE',{config}));
    const [a,b]=await Promise.all([store.handle(request('TURN',{action:'say',text:'short-rest',state_version:1})),store.handle(request('TURN',{action:'say',text:'short-rest',state_version:1}))]);
    assert.deepEqual([a.result,b.result].sort(),['ok','stale']);assert.equal(a.state_version,2);assert.equal(b.state_version,2);assert.deepEqual(a.view,b.view);assert.equal(a.view.rules?.hitDice,1);assert.match(a.view.time,/09:00/);
    const recovered=await store.handle(request('RESUME'));assert.equal(recovered.state_version,2);assert.deepEqual(recovered.view,a.view);
  } finally {store.close();}
});

test('session-zero draft resumes, deduplicates interview answer and forges through four real passes',async()=>{
  const {store,request}=fixture();
  try {
    const initial={...config,heroName:'',worldPrompt:'',playerConcept:''};
    const created=await store.draft(request('SESSION_CREATE',{config:initial,player_count:1}));
    assert.equal(created.type,'DRAFT_UPDATED');assert.equal(created.phase,'session_zero');
    const answer=request('DRAFT_ANSWER',{config:initial,text:'I want a dark cyberpunk campaign. I play as a guardian. My name is Vela.'});
    const updated=await store.draft(answer);assert.equal(updated.config.setting,'cyberpunk');assert.equal(updated.config.heroName,'Vela');assert.equal(updated.config.scope,'campaign');assert.ok(updated.question);
    const duplicate=await store.draft({...answer,text:'I want fantasy instead'});assert.deepEqual(duplicate.config,updated.config);
    const resumed=await store.draft(request('RESUME_DRAFT'));assert.deepEqual(resumed.config,updated.config);
    await assert.rejects(store.draft(request('RESUME_DRAFT',{player_id:randomUUID()})),(error:Error)=>error instanceof Fault&&error.message==='missing');
    const progress:number[]=[];const forged=await store.handle(request('FORGE',{config:resumed.config,offline:true}),pct=>progress.push(pct));
    assert.deepEqual(progress,[25,50,75,100]);assert.equal(forged.state_version,1);assert.equal(forged.view.phase,'explore');assert.equal(forged.view.heroName,'Vela');assert.equal(forged.view.setting,'cyberpunk');assert.ok(forged.view.nodes.length>=6);assert.equal(forged.view.seed,undefined);
    await assert.rejects(store.draft(request('RESUME_DRAFT')),(error:Error)=>error instanceof Fault&&error.message==='missing');
    const recovered=await store.handle(request('RESUME'));assert.deepEqual(recovered.view,forged.view);
  } finally {store.close();}
});

test('New sessions default to strict rules and retain explicit story mode',async()=>{
 for(const mode of [undefined,true,false]){
  const {store,request}=fixture();
  try{
   const cfg=mode===undefined?config:{...config,strictDnd2024:mode};
   await store.handle(request('CREATE',{config:cfg}));
   const rested=await store.handle(request('TURN',{action:'short-rest',state_version:1}));
   assert.equal(rested.view.rules?.hitDice,mode===false?0:1);
  }finally{store.close()}
 }
});
