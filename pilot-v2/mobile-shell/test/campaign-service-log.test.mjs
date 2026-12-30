import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,validateCampaignView} from '../src/browser/campaign-client.mjs';
const gameId='b'.repeat(32);
const sheet={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const hire=()=>({kind:'HIRE',number:1,person:'Private worker',work:'Keep records',place:'Port',minute:1,remainingMinutes:1400,priceCp:200});
const work=()=>({kind:'WORK',number:1,person:'Private worker',work:'Keep records',place:'Port',minute:2,remainingMinutes:10,beneficiary:'Keeper',minutes:10,status:'RUNNING'});
const log=(page=1)=>({page,pages:2,total:7,running:1,entries:page===1?[work(),...Array.from({length:5},(_,i)=>({...hire(),number:i+1}))]:[{...hire(),number:6}]});
const base=(page=1)=>({phase:'PLAY',revision:4,seat:'p1',company:{starter:'p1',premise:'World',heroes:[{seat:'p1',character:'One',basis:'FIGHTER'}]},world:{place:'Port',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},sheet,serviceLog:log(page)});
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
const result=(view=base(2),status=200,id=gameId)=>({ok:status===200,status,json:async()=>({status,view,gameId:id})});
const ready=options=>{const client=new CampaignClient(options);client.loaded=true;client.adopt(base(),gameId);return client;};
test('serviceLog validates strict paged private records and rejects malformed counts, entries and leaked phases',()=>{
  validateCampaignView(base());validateCampaignView(base(2));
  for(const patch of [{page:0},{page:3},{page:'1'},{pages:3},{pages:null},{total:0},{total:6},{running:0},{running:8},{entries:[]},{entries:null},{secret:'private'}])invalid({...base(),serviceLog:{...log(),...patch}});
  for(const patch of [{kind:'OTHER'},{number:0},{number:'1'},{person:''},{person:'x'.repeat(61)},{work:'x'.repeat(121)},{place:''},{place:'x'.repeat(601)},{minute:-1},{minute:1.5},{remainingMinutes:1441},{priceCp:1},{beneficiary:'Keeper'},{status:'DONE'}])invalid({...base(2),serviceLog:{...log(2),entries:[{...hire(),...patch}]}});
  for(const patch of [{minutes:2},{status:'OTHER'},{status:'DONE'},{remainingMinutes:11},{remainingMinutes:-1},{remainingMinutes:0},{beneficiary:'x'.repeat(601)},{priceCp:20}])invalid({...base(),serviceLog:{...log(),entries:[{...work(),...patch},...log().entries.slice(1)]}});
  for(const entry of [null,[],{...work(),status:'DONE',remainingMinutes:1},{...work(),status:'INTERRUPTED',remainingMinutes:1}])invalid({...base(2),serviceLog:{...log(2),entries:[entry]}});
  for(const phase of ['HANDOFF','DRAFT','REJECTED'])invalid({...base(),phase});
  for(const status of ['DONE','INTERRUPTED'])validateCampaignView({...base(2),serviceLog:{...log(2),entries:[{...work(),status,remainingMinutes:0}]}});
});
test('service pages use exact no-store read envelope without operation, pending or browser persistence',async()=>{
  const sent=[],stored=[];const client=ready({storage:{setItem:(...args)=>stored.push(args)},fetcher:async(_,request)=>{sent.push(request);return result();}});
  assert.equal(await client.servicePage(2),true);assert.deepEqual(JSON.parse(sent[0].body),{gameId,seat:'p1',expected:4,servicePage:2});
  assert.equal(sent[0].cache,'no-store');assert.equal(client.view.serviceLog.page,2);assert.equal(client.pending,null);assert.deepEqual(stored,[]);
  for(const page of [0,3,'1',null,1.5])assert.equal(await client.servicePage(page),false);assert.equal(sent.length,1);
  assert.equal(await client.servicePage(1),false);assert.equal(client.serviceFault,'INVALID_RESPONSE');
});
test('page errors preserve accepted record and retry only the read, reload resumes page one',async()=>{
  let fail=true;const sent=[];const fetcher=async(_,request)=>{const body=JSON.parse(request.body);sent.push(body);if(fail)throw Error('offline');return result(body.servicePage?base(body.servicePage):base());};
  const client=ready({fetcher});assert.equal(await client.servicePage(2),false);assert.equal(client.serviceFault,'offline');assert.equal(client.fault,null);assert.equal(client.pending,null);assert.equal(client.view.serviceLog.page,1);
  fail=false;assert.equal(await client.servicePage(2),true);assert.equal(client.serviceFault,null);
  const restored=new CampaignClient({fetcher});assert.equal(await restored.resume(),true);assert.equal(restored.view.serviceLog.page,1);assert.deepEqual(sent.at(-1),{});
});
test('409 page read rereads canonical HANDOFF and clears all personal history without replay',async()=>{
  const sent=[];const client=ready({fetcher:async(_,request)=>{const body=JSON.parse(request.body);sent.push(body);return body.servicePage?result(null,409):result({phase:'HANDOFF',revision:5,seat:'p2'});}});
  assert.equal(await client.servicePage(2),false);assert.deepEqual(sent,[{gameId,seat:'p1',expected:4,servicePage:2},{}]);assert.deepEqual(client.view,{phase:'HANDOFF',revision:5,seat:'p2'});assert.equal(client.pending,null);assert.equal(client.serviceFault,null);
});
test('delayed page never replaces changed revision, seat or game and duplicate clicks never send',async()=>{
  for(const change of ['revision','seat','game']){
    let finish;const client=ready({fetcher:async()=>{await new Promise(resolve=>finish=resolve);return result();}});const waiting=client.servicePage(2);assert.equal(client.busy,true);assert.equal(await client.servicePage(1),false);assert.equal(await client.command('CONTINUE'),false);
    if(change==='game'){client.gameId='d'.repeat(32);client.view=null;}else client.adopt({phase:'HANDOFF',revision:5,seat:change==='seat'?'p2':'p1'},gameId);
    finish();assert.equal(await waiting,false);assert.notEqual(client.view?.phase,'PLAY');assert.equal(client.serviceFault,null);
  }
});
test('page read requires loaded PLAY identity and refuses pending recovery or fault',async()=>{
  let sent=0;const client=ready({fetcher:async()=>{sent++;return result();}});
  for(const patch of [{loaded:false},{gameId:null},{view:{phase:'HANDOFF',revision:5,seat:'p2'}},{pending:{}},{fault:'offline'}]){const prior={...client};Object.assign(client,patch);assert.equal(await client.servicePage(2),false);Object.assign(client,prior);}assert.equal(sent,0);
});

test('strict serviceLog rejects each omitted key and running entries outside the leading deadline order',()=>{
  for(const key of Object.keys(log())){const value=log();delete value[key];invalid({...base(),serviceLog:value});}
  for(const entry of [hire(),work()])for(const key of Object.keys(entry)){const value={...entry};delete value[key];invalid({...base(2),serviceLog:{...log(2),entries:[value]}});}
  invalid({...base(),serviceLog:{...log(),entries:[hire(),work(),...log().entries.slice(2)]}});
  invalid({...base(),serviceLog:{...log(),running:2,entries:[{...work(),minute:9},work(),...log().entries.slice(2)]}});
});
test('read rejects mismatched page identity without adopting it and revision changes reset personal navigation',async()=>{
  for(const view of [null,{...base(2),revision:5},{...base(2),seat:'p2',company:{...base().company,heroes:[...base().company.heroes,{seat:'p2',character:'Two',basis:'ROGUE'}]}},{phase:'HANDOFF',revision:5,seat:'p2'},base()]){
    const client=ready({fetcher:async()=>result(view)});assert.equal(await client.servicePage(2),false);assert.equal(client.view.serviceLog.page,1);assert.equal(client.serviceFault,'INVALID_RESPONSE');
  }
  const client=ready();client.serviceOpen=true;client.serviceFault='offline';client.serviceTarget=2;client.adopt({...base(),revision:5},gameId);assert.equal(client.serviceFault,null);assert.equal(client.serviceTarget,null);assert.equal(client.serviceOpen,false);assert.equal(client.view.serviceLog.page,1);
});

function roster(page=1) {
  const rows=Array.from({length:7},(_,i)=>({...hire(),number:i+1,person:'Provider '+(i+1)}));
  const serviceLog={page:1,pages:2,total:8,running:1,entries:[work(),...rows.slice().reverse().slice(0,5)]};
  return {...base(),minute:41,serviceLog,activeLog:{page,pages:2,total:7,entries:rows.slice(6*(page-1),6*page)}};
}
test('current contracts reject expired, duplicate, inconsistent, hidden and out-of-order rows',()=>{
  const view=roster(),log=view.activeLog,rows=log.entries;
  validateCampaignView(view);validateCampaignView(roster(2));
  for (const patch of [{page:0},{pages:4},{total:0},{total:9},{secret:'X'},{entries:[]},
    {entries:rows.slice().reverse()},{entries:[...rows.slice(0,5),rows[4]]},
    ...[work(),null,{...rows[0],remainingMinutes:0},{...rows[0],remainingMinutes:1},
      {...rows[0],contact:'private'},{...rows[0],minute:42}].map(row=>({entries:[row,...rows.slice(1)]}))]) {
    invalid({...view,activeLog:{...log,...patch}});
  }
  invalid({...view,serviceLog:undefined});
  invalid({phase:'HANDOFF',seat:'p2',revision:5,activeLog:log});
});
test('current contracts turn their own pages without an operation and lose the page on handoff',async()=>{
  const sent=[],storage=[];
  const client=ready({storage:{setItem:(...args)=>storage.push(args)},fetcher:async(_,input)=>{
    sent.push(JSON.parse(input.body));return result(roster(2));
  }});
  client.adopt(roster(),gameId);
  assert.equal(await client.activePage(2),true);
  assert.equal(client.view.activeLog.entries[0].person,'Provider 7');
  assert.equal(client.activeOpen,true);
  assert.equal(await client.activePage(3),false);
  assert.deepEqual(sent,[{gameId,seat:'p1',expected:4,activePage:2}]);
  assert.equal(storage.length,0);
  client.adopt({phase:'HANDOFF',seat:'p2',revision:5},gameId);
  assert.equal(client.activeOpen,false);
  assert.equal(await client.activePage(1),false);
  assert.ok(!JSON.stringify(client.view).includes('Provider'));
});
test('a delayed active contract page cannot reopen after passing the phone',async()=>{
  let finish;
  const client=ready({fetcher:async()=>{await new Promise(resolve=>finish=resolve);return result(roster(2));}});
  client.adopt(roster(),gameId);
  const waiting=client.activePage(2);
  client.adopt({phase:'HANDOFF',seat:'p2',revision:5},gameId);
  finish();
  assert.equal(await waiting,false);
  assert.equal(client.view.phase,'HANDOFF');
  assert.equal(client.activeOpen,false);
  assert.equal(client.activeFault,null);
});

test('a page draw failure cannot keep the table locked or send a command',async()=>{
  let reads=0;
  const client=ready({changed:()=>{throw Error('a sensitive value');},fetcher:async()=>{reads++;return result();}});
  assert.equal(await client.servicePage(2),false);
  assert.equal(client.busy,false);assert.equal(reads,0);
  assert.equal(client.serviceFault,'RENDER_FAILED');
  client.changed=()=>{};
  assert.equal(await client.servicePage(2),true);
  assert.equal(reads,1);assert.equal(client.view.serviceLog.page,2);
});
test('a page timeout releases immediately even if body decoding ignores cancellation',async()=>{
  const wait=Promise.withResolvers();
  const client=ready({timeoutMs:20,fetcher:async()=>({...result(),json:()=>wait.promise})});
  let released=false;
  const timer=setTimeout(()=>{released=true;wait.resolve(result().json());},770);
  try {
    assert.equal(await client.servicePage(2),false);
    assert.equal(released,false,'timeout must release before decode finishes');
    assert.equal(client.serviceFault,'TIMEOUT');assert.equal(client.busy,false);
    assert.equal(client.view.serviceLog.page,1);
    wait.resolve(result().json());await new Promise(resolve=>setImmediate(resolve));
    assert.equal(client.view.serviceLog.page,1);
  } finally {clearTimeout(timer);wait.resolve(result().json());}
});
