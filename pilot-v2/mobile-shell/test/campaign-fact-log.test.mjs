import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,validateCampaignView} from '../src/browser/campaign-client.mjs';
const gameId='b'.repeat(32);
const sheet={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const purchase=number=>({kind:'PURCHASE',number,person:'Original seller',place:'Old district',weapon:'weapon:dagger',priceCp:200});
const aid=number=>({kind:'AID',number,person:'Original recipient',place:'Other district',words:'I help <without changing my words> & keep this quote.'});
const log=(page=1)=>({page,pages:2,total:8,entries:page===1?[aid(8),purchase(7),aid(6),purchase(5),aid(4),purchase(3)]:[aid(2),purchase(1)]});
const service=(page=1)=>({page,pages:2,total:7,running:0,entries:Array.from({length:page===1?6:1},(_,i)=>({kind:'HIRE',number:7-(page-1)*6-i,person:'Private worker',work:'Records',place:'Port',minute:1,remainingMinutes:1400,priceCp:200}))});
const base=(page=1,servicePage=1)=>({phase:'PLAY',revision:4,seat:'p1',company:{starter:'p1',premise:'World',heroes:[{seat:'p1',character:'One',basis:'FIGHTER'},{seat:'p2',character:'Two',basis:'ROGUE'}]},world:{place:'Current district',person:'Current resident',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},sheet,factLog:log(page),serviceLog:service(servicePage)});
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
const result=(view=base(2),status=200,id=gameId)=>({ok:status===200,status,json:async()=>({status,view,gameId:id})});
const ready=options=>{const client=new CampaignClient(options);client.loaded=true;client.adopt(base(),gameId);return client;};
test('facts enforce closed shapes, private sequence, counts, bounds and PLAY ownership',()=>{
  validateCampaignView(base());validateCampaignView(base(2));
  for(const patch of [{page:0},{page:3},{page:'1'},{pages:3},{total:0},{total:7},{entries:[]},{entries:null},{running:0},{secret:'private'}])invalid({...base(),factLog:{...log(),...patch}});
  for(const entry of [null,[],{...purchase(1),number:2},{...purchase(1),kind:'HIRE'},{...purchase(1),priceCp:0},{...purchase(1),priceCp:'1'},{...purchase(1),priceCp:0.5},{...purchase(1),priceCp:Number.MAX_SAFE_INTEGER+1},{...purchase(1),weapon:'weapon:unknown'},{...purchase(1),person:''},{...purchase(1),person:'x'.repeat(601)},{...purchase(1),place:'x'.repeat(601)},{...purchase(1),eventId:5},{...aid(1),words:''},{...aid(1),words:'x'.repeat(513)},{...aid(1),weapon:'weapon:dagger'}])invalid({...base(2),factLog:{page:1,pages:1,total:1,entries:[entry]}});
  for(const key of Object.keys(log())){const value=log();delete value[key];invalid({...base(),factLog:value});}
  for(const entry of [purchase(1),aid(1)])for(const key of Object.keys(entry)){const value={...entry};delete value[key];invalid({...base(),factLog:{page:1,pages:1,total:1,entries:[value]}});}
  for(const phase of ['DRAFT','REJECTED','HANDOFF'])invalid({...base(),phase});invalid({...base(),sheet:null});
  validateCampaignView({...base(),factLog:{page:1,pages:1,total:1,entries:[{...aid(1),person:'x'.repeat(600),place:'x'.repeat(600),words:'x'.repeat(512)}]}});
});
test('facts use exact no-store read, no pending operation or storage and keep service read available',async()=>{
  const sent=[],stored=[];const client=ready({storage:{setItem:(...args)=>stored.push(args)},fetcher:async(_,request)=>{sent.push(request);const body=JSON.parse(request.body);return result(base(body.factPage??1,body.servicePage??1));}});
  assert.equal(await client.factPage(2),true);assert.deepEqual(JSON.parse(sent[0].body),{gameId,seat:'p1',expected:4,factPage:2});assert.equal(sent[0].cache,'no-store');assert.equal(client.view.factLog.page,2);assert.equal(client.pending,null);assert.deepEqual(stored,[]);
  client.factOpen=true;assert.equal(await client.servicePage(2),true);assert.equal(client.view.factLog.page,1);assert.equal(client.view.serviceLog.page,2);assert.equal(client.factOpen,true);
  assert.deepEqual(JSON.parse(sent[1].body),{gameId,seat:'p1',expected:4,servicePage:2});assert.equal(await client.factPage(2),true);assert.equal(client.view.serviceLog.page,1);
  for(const page of [0,3,'1',null,1.5])assert.equal(await client.factPage(page),false);assert.equal(sent.length,3);
});
test('fact errors preserve accepted record, separate service error, and retry read only',async()=>{
  let fail=true;const sent=[];const client=ready({fetcher:async(_,request)=>{const body=JSON.parse(request.body);sent.push(body);if(fail)throw Error('offline');return result(base(body.factPage??1,body.servicePage??1));}});
  client.serviceFault='service offline';client.serviceTarget=2;client.serviceOpen=true;
  assert.equal(await client.factPage(2),false);assert.equal(client.factFault,'offline');assert.equal(client.fault,null);assert.equal(client.pending,null);assert.equal(client.view.factLog.page,1);assert.equal(client.serviceFault,'service offline');
  fail=false;assert.equal(await client.factPage(2),true);assert.equal(client.factFault,null);assert.equal(client.serviceFault,'service offline');assert.equal(client.serviceTarget,2);assert.equal(client.serviceOpen,true);
  const restored=new CampaignClient({fetcher:client.fetcher});assert.equal(await restored.resume(),true);assert.equal(restored.view.factLog.page,1);assert.deepEqual(sent.at(-1),{});
});
test('409 facts read rereads canonical HANDOFF and clears both journals and errors',async()=>{
  const sent=[];const client=ready({fetcher:async(_,request)=>{const body=JSON.parse(request.body);sent.push(body);return body.factPage?result(null,409):result({phase:'HANDOFF',revision:5,seat:'p2'});}});
  client.serviceOpen=true;client.serviceFault='offline';client.factOpen=true;
  assert.equal(await client.factPage(2),false);assert.deepEqual(sent,[{gameId,seat:'p1',expected:4,factPage:2},{}]);assert.deepEqual(client.view,{phase:'HANDOFF',revision:5,seat:'p2'});assert.equal(client.factFault,null);assert.equal(client.serviceFault,null);assert.equal(client.factOpen,false);assert.equal(client.serviceOpen,false);
});
test('delayed facts discard changed identity and duplicate read or action cannot send',async()=>{
  for(const change of ['revision','seat','game','same-revision-view']){
    let finish;const client=ready({fetcher:async()=>{await new Promise(resolve=>finish=resolve);return result();}});const waiting=client.factPage(2);assert.equal(client.busy,true);assert.equal(await client.factPage(1),false);assert.equal(await client.servicePage(2),false);assert.equal(await client.command('CONTINUE'),false);
    if(change==='game'){client.gameId='d'.repeat(32);client.view=null;}else if(change==='same-revision-view')client.adopt(base(),gameId);else client.adopt({phase:'HANDOFF',revision:5,seat:change==='seat'?'p2':'p1'},gameId);
    finish();assert.equal(await waiting,false);assert.notEqual(client.view?.factLog?.page,2);assert.equal(client.factFault,null);
  }
});
test('fact reads reject mismatched pages, identity, missing log and non-first second journal',async()=>{
  for(const view of [null,{...base(2),revision:5},{...base(2),seat:'p2'},{phase:'HANDOFF',revision:5,seat:'p2'},base(),{...base(2),factLog:undefined},base(2,2)]){
    const client=ready({fetcher:async()=>result(view)});assert.equal(await client.factPage(2),false);assert.equal(client.view.factLog.page,1);assert.equal(client.factFault,'INVALID_RESPONSE');
  }
  const client=ready({fetcher:async()=>result(base(2),200,'d'.repeat(32))});assert.equal(await client.factPage(2),false);assert.equal(client.factFault,'INVALID_RESPONSE');
  const serviceClient=ready({fetcher:async()=>result(base(2,2))});assert.equal(await serviceClient.servicePage(2),false);assert.equal(serviceClient.serviceFault,'INVALID_RESPONSE');
});
test('ordinary read rejects non-first facts and revision change or absent log resets navigation',async()=>{
  const client=new CampaignClient({fetcher:async()=>result(base(2))});assert.equal(await client.resume(),false);assert.equal(client.fault,'INVALID_RESPONSE');
  const active=ready();active.factOpen=true;active.factFault='offline';active.factTarget=2;active.adopt({...base(),revision:5},gameId);assert.equal(active.factFault,null);assert.equal(active.factTarget,null);assert.equal(active.factOpen,false);
  active.factOpen=true;active.factFault='offline';active.factTarget=2;const absent=base();delete absent.factLog;active.adopt({...absent,revision:5},gameId);assert.equal(active.factFault,null);assert.equal(active.factOpen,false);
});
test('fact read needs loaded PLAY identity and no pending recovery or client fault',async()=>{
  let sent=0;const client=ready({fetcher:async()=>{sent++;return result();}});
  for(const patch of [{loaded:false},{gameId:null},{view:{phase:'HANDOFF',revision:5,seat:'p2'}},{view:{...base(),factLog:undefined}},{pending:{}},{fault:'offline'}]){const prior={...client};Object.assign(client,patch);assert.equal(await client.factPage(2),false);Object.assign(client,prior);}assert.equal(sent,0);
});
test('facts reject a non-weapon catalog key even when its RU and EN labels exist',()=>{
  invalid({...base(),factLog:{page:1,pages:1,total:1,entries:[{...purchase(1),weapon:'shield'}]}});
});
test('unchanged-revision pagination rejects changing counts in either personal journal',async()=>{
  const altered=base(2);altered.factLog={page:2,pages:2,total:9,entries:[aid(3),purchase(2),aid(1)]};
  const changedOther=base(2);changedOther.serviceLog={...service(),total:8};
  const missingOther=base(2);delete missingOther.serviceLog;
  for(const view of [altered,changedOther,missingOther]){
    const client=ready({fetcher:async()=>result(view)});assert.equal(await client.factPage(2),false);assert.equal(client.factFault,'INVALID_RESPONSE');assert.equal(client.view.factLog.total,8);assert.equal(client.view.serviceLog.total,7);
  }
  const changedFacts=base(1,2);delete changedFacts.factLog;
  const client=ready({fetcher:async()=>result(changedFacts)});assert.equal(await client.servicePage(2),false);assert.equal(client.serviceFault,'INVALID_RESPONSE');
});
test('delayed canonical reread after page conflict cannot replace a newer view or its loaded status',async()=>{
  for(const kind of ['fact','service'])for(const failRefresh of [false,true]){
    let finish;let readStarted;const started=new Promise(resolve=>readStarted=resolve);
    const client=ready({fetcher:async(_,request)=>{
      const body=JSON.parse(request.body);if(body[kind+'Page'])return result(null,409);
      readStarted();await new Promise(resolve=>finish=resolve);if(failRefresh)throw Error('old network failure');return result(base());
    }});
    const waiting=client[kind+'Page'](2);await started;const newer={phase:'HANDOFF',revision:5,seat:'p2'};client.adopt(newer,gameId);finish();
    assert.equal(await waiting,false);assert.equal(client.view,newer);assert.equal(client.loaded,true);assert.equal(client.fault,null);assert.equal(client.factFault,null);assert.equal(client.serviceFault,null);
  }
});
