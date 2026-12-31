import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,validateCampaignView} from '../src/browser/campaign-client.mjs';
const gameId='b'.repeat(32);
const sheet={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const entry=number=>({number,seat:number%2?'p1':'p2',words:'I ask <without changing my words>.',reply:'The keeper opens the gate.',development:'A path through the orchard is now open.'});
const log=(page=1,total=8)=>({page,pages:Math.ceil(total/6),total,entries:Array.from({length:Math.min(6,total-(page-1)*6)},(_,i)=>entry(total-(page-1)*6-i))});
const base=(page=1)=>({phase:'PLAY',revision:4,seat:'p1',company:{starter:'p1',premise:'World',heroes:[{seat:'p1',character:'Ash',basis:'FIGHTER'},{seat:'p2',character:'Briar',basis:'ROGUE'}]},world:{place:'Orchard',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},sheet,factLog:{page:1,pages:1,total:1,entries:[{kind:'AID',number:1,person:'Keeper',place:'Orchard',words:'I help.'}]},chronicleLog:log(page)});
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
const result=(view=base(2),status=200,id=gameId)=>({ok:status===200,status,json:async()=>({status,view,gameId:id})});
const ready=options=>{const client=new CampaignClient(options);client.loaded=true;client.adopt(base(),gameId);return client;};
test('chronicle validates exact public ordinal pages and party-attributed committed prose',()=>{
  validateCampaignView(base());validateCampaignView(base(2));invalid({...base(),chronicleLog:{page:1,pages:1,total:1,entries:[{number:1,seat:'p1',words:'',reply:'',development:''}]}});
  for(const patch of [{page:0},{page:3},{page:'1'},{pages:3},{total:0},{total:7},{entries:[]},{entries:null},{running:0},{secret:'hidden'}])invalid({...base(),chronicleLog:{...log(),...patch}});
  for(const key of Object.keys(log())){const value=log();delete value[key];invalid({...base(),chronicleLog:value});}
  for(const value of [null,[],{...entry(1),number:2},{...entry(1),number:'1'},{...entry(1),number:0},{...entry(1),seat:'p3'},{...entry(1),seat:null},{...entry(1),eventId:204},{...entry(1),kind:'SCENE'},{...entry(1),status:'PENDING'},{...entry(1),words:'  '},{...entry(1),reply:'a\u0000b'},{...entry(1),development:'a\u202Eb'},{...entry(1),words:1},{...entry(1),reply:null},{...entry(1),development:[]},{...entry(1),words:'x'.repeat(513)},{...entry(1),reply:'x'.repeat(601)},{...entry(1),development:'x'.repeat(601)}])invalid({...base(),chronicleLog:{page:1,pages:1,total:1,entries:[value]}});
  for(const key of Object.keys(entry(1))){const value=entry(1);delete value[key];invalid({...base(),chronicleLog:{page:1,pages:1,total:1,entries:[value]}});}
  for(const phase of ['DRAFT','REJECTED','HANDOFF'])invalid({...base(),phase});
  const shuffled=log();[shuffled.entries[0],shuffled.entries[1]]=[shuffled.entries[1],shuffled.entries[0]];invalid({...base(),chronicleLog:shuffled});
});
test('chronicle sends exact no-store READ without command, pending operation or stored prose',async()=>{
  const sent=[],stored=[];const client=ready({storage:{setItem:(...args)=>stored.push(args)},fetcher:async(_,request)=>{sent.push(request);return result(base(JSON.parse(request.body).chroniclePage??1));}});
  assert.equal(await client.chroniclePage(2),true);assert.deepEqual(JSON.parse(sent[0].body),{gameId,seat:'p1',expected:4,chroniclePage:2});assert.equal(sent[0].cache,'no-store');assert.equal(client.view.chronicleLog.page,2);assert.equal(client.pending,null);assert.deepEqual(stored,[]);
  for(const page of [0,3,'1',null,1.5])assert.equal(await client.chroniclePage(page),false);assert.equal(sent.length,1);
});
test('chronicle failures preserve accepted page and retry only the requested read',async()=>{
  let fail=true;const sent=[];const client=ready({fetcher:async(_,request)=>{sent.push(JSON.parse(request.body));if(fail)throw Error('offline');return result();}});
  client.factFault='facts offline';assert.equal(await client.chroniclePage(2),false);assert.equal(client.chronicleFault,'offline');assert.equal(client.fault,null);assert.equal(client.pending,null);assert.equal(client.view.chronicleLog.page,1);assert.equal(client.factFault,'facts offline');
  fail=false;assert.equal(await client.chroniclePage(client.chronicleTarget),true);assert.equal(client.chronicleFault,null);assert.equal(client.factFault,'facts offline');assert.deepEqual(sent,[{gameId,seat:'p1',expected:4,chroniclePage:2},{gameId,seat:'p1',expected:4,chroniclePage:2}]);
});
test('chronicle conflict rereads canonical HANDOFF and clears loaded journal and errors',async()=>{
  const sent=[];const client=ready({fetcher:async(_,request)=>{const body=JSON.parse(request.body);sent.push(body);return body.chroniclePage?result(null,409):result({phase:'HANDOFF',revision:5,seat:'p2'});}});
  client.factOpen=true;client.factFault='offline';assert.equal(await client.chroniclePage(2),false);assert.deepEqual(sent,[{gameId,seat:'p1',expected:4,chroniclePage:2},{}]);assert.deepEqual(client.view,{phase:'HANDOFF',revision:5,seat:'p2'});assert.equal(client.chronicleOpen,false);assert.equal(client.chronicleFault,null);assert.equal(client.factOpen,false);assert.equal(client.factFault,null);
});
test('late chronicle reads cannot cross view, revision, seat or game changes, or overlap an action',async()=>{
  for(const change of ['revision','seat','game','same-revision-view']){
    let finish;const client=ready({fetcher:async()=>{await new Promise(resolve=>finish=resolve);return result();}});const waiting=client.chroniclePage(2);assert.equal(client.busy,true);assert.equal(await client.chroniclePage(1),false);assert.equal(await client.command('CONTINUE'),false);
    if(change==='game'){client.gameId='d'.repeat(32);client.view=null;}else if(change==='same-revision-view')client.adopt(base(),gameId);else client.adopt({phase:'HANDOFF',revision:5,seat:change==='seat'?'p2':'p1'},gameId);
    finish();assert.equal(await waiting,false);assert.notEqual(client.view?.chronicleLog?.page,2);assert.equal(client.chronicleFault,null);
  }
});
test('chronicle page responses reject stale identity, wrong pages and changing same-revision counts',async()=>{
  for(const view of [null,{...base(2),revision:5},{...base(2),seat:'p2'},{phase:'HANDOFF',revision:5,seat:'p2'},base(),{...base(2),chronicleLog:undefined},{...base(2),chronicleLog:log(2,9)}]){
    const client=ready({fetcher:async()=>result(view)});assert.equal(await client.chroniclePage(2),false);assert.equal(client.view.chronicleLog.page,1);assert.equal(client.chronicleFault,'INVALID_RESPONSE');
  }
  const client=ready({fetcher:async()=>result(base(2),200,'d'.repeat(32))});assert.equal(await client.chroniclePage(2),false);assert.equal(client.chronicleFault,'INVALID_RESPONSE');
});
test('normal read starts at page one, while revision changes and absent logs reset navigation',async()=>{
  const client=new CampaignClient({fetcher:async()=>result(base(2))});assert.equal(await client.resume(),false);assert.equal(client.fault,'INVALID_RESPONSE');
  const active=ready();active.chronicleOpen=true;active.chronicleFault='offline';active.chronicleTarget=2;active.adopt({...base(),revision:5},gameId);assert.equal(active.chronicleOpen,false);assert.equal(active.chronicleFault,null);assert.equal(active.chronicleTarget,null);
  const absent={...base(),revision:5};delete absent.chronicleLog;active.chronicleOpen=true;active.adopt(absent,gameId);assert.equal(active.chronicleOpen,false);
});
test('chronicle requires loaded PLAY identity and no pending recovery or client fault',async()=>{
  let sent=0;const client=ready({fetcher:async()=>{sent++;return result();}});
  for(const patch of [{loaded:false},{gameId:null},{view:{phase:'HANDOFF',revision:5,seat:'p2'}},{view:{...base(),chronicleLog:undefined}},{pending:{}},{fault:'offline'}]){const prior={...client};Object.assign(client,patch);assert.equal(await client.chroniclePage(2),false);Object.assign(client,prior);}assert.equal(sent,0);
});
test('late conflict refresh cannot restore an earlier chronicle or overwrite current HANDOFF',async()=>{
  for(const failRefresh of [false,true]){
    let finish,readStarted;const started=new Promise(resolve=>readStarted=resolve);const client=ready({fetcher:async(_,request)=>{if(JSON.parse(request.body).chroniclePage)return result(null,409);readStarted();await new Promise(resolve=>finish=resolve);if(failRefresh)throw Error('old offline');return result(base());}});
    const waiting=client.chroniclePage(2);await started;const newer={phase:'HANDOFF',revision:5,seat:'p2'};client.adopt(newer,gameId);finish();assert.equal(await waiting,false);assert.equal(client.view,newer);assert.equal(client.loaded,true);assert.equal(client.fault,null);assert.equal(client.chronicleFault,null);
  }
});
test('first reveal allows another hero’s public scene before the new seat has a sheet',()=>{
  const {sheet:unused,factLog:personal,...view}=base();
  const revealed={...view,seat:'p2',sheet:null,chronicleLog:{page:1,pages:1,total:1,entries:[{...entry(1),seat:'p1'}]}};
  validateCampaignView(revealed);
  invalid({...revealed,phase:'HANDOFF'});
});
