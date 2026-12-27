import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView} from '../src/browser/campaign-client.mjs';
const operation='a'.repeat(32),gameId='b'.repeat(32);
const base=()=>({phase:'PLAY',revision:4,seat:'p1',company:{starter:'p1',premise:'Open world',heroes:[{seat:'p1',character:'One',basis:'FIGHTER'},{seat:'p2',character:'Two',basis:'ROGUE'}]},world:{place:'Harbor',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{}});
const proposal=()=>({kind:'INFLUENCE',person:'Keeper',words:'  Please stop charging us.\nWe can discuss this.  ',ceasefire:false});
const parley=()=>({...base(),battle:null,pending:null,activity:null,parley:proposal()});
const vote=()=>({...parley(),seat:'p2',parley:{...proposal(),kind:'TRUCE_VOTE',ceasefire:true}});
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
test('parley expands legacy PLAY only, preserves exact words and supports personal truce votes',()=>{
  for(const view of [base(),parley(),vote(),{...parley(),parley:{...proposal(),ceasefire:true}}])assert.equal(validateCampaignView(view),view);
  assert.equal(validateCampaignView(parley()).parley.words,proposal().words);
  const people=[{person:'Keeper',need:'Need',down:false,wounded:false},{person:'Porter',need:'Other',down:false,wounded:false}];
  assert.equal(validateCampaignView({...parley(),people,parley:{...proposal(),person:'Porter'}}).parley.person,'Porter');
});
test('parley rejects missing, extra, malformed fields and unknown public recipient',()=>{
  for(const patch of [{kind:'WALK'},{kind:null},{person:''},{person:' '},{person:'Other'},{person:'resident:opening'},{words:''},{words:' '},{words:2},{ceasefire:1},{ceasefire:'true'},{kind:'TRUCE_VOTE',ceasefire:false},{hidden:'private'},{recipient:'resident:opening'},{onRefusal:'hidden'}])invalid({...parley(),parley:{...proposal(),...patch}});
  for(const key of Object.keys(proposal())){const value=proposal();delete value[key];invalid({...parley(),parley:value});}
  for(const value of [null,[],{},true,'words'])invalid({...parley(),parley:value});
});
test('parley requires explicit null battle pending activity and excludes every competing flow',()=>{
  for(const key of ['battle','pending','activity'])for(const value of [undefined,{},false])invalid({...parley(),[key]:value});
  for(const patch of [{phase:'DRAFT'},{phase:'REJECTED'},{phase:'HANDOFF'},{rest:{}},{plan:{}},{rally:{}},{pack:{offer:{}}}])invalid({...parley(),...patch});
  for(const key of ['battle','pending','activity']){const view=parley();delete view[key];invalid(view);}
  invalid({phase:'HANDOFF',revision:5,seat:'p2',parley:proposal()});
});
test('parley command envelopes allow only empty CONFIRM CANCEL CONTINUE',()=>{
  for(const view of [parley(),vote()]){
    for(const verb of ['CONFIRM','CANCEL','CONTINUE']){
      assert.deepEqual(commandFor(view,verb,{},null,operation).input,{});
      for(const input of [{person:'Keeper'},{words:'Other'},{ceasefire:true},{join:true},{speed:30},[],null])assert.throws(()=>commandFor(view,verb,input,null,operation),/INVALID_COMMAND/);
    }
    for(const verb of ['PASS','SPEAK','ROLL','REVEAL','REACT','BATTLE','GEAR','SHEET','REST_FINISH','NPC_STEP'])assert.throws(()=>commandFor(view,verb,{},null,operation),/INVALID_COMMAND/);
  }
});
test('active parley client rejects bypass without persisting or sending and CONTINUE retains window',async()=>{
  const sent=[],saved=[];const view=parley();
  const client=new CampaignClient({storage:{setItem:(...args)=>saved.push(args)},fetcher:async(_,request)=>{sent.push(JSON.parse(request.body));return{ok:true,status:200,json:async()=>({status:200,view,gameId})};}});
  client.loaded=true;client.view=view;client.gameId=gameId;
  for(const [verb,input]of [['SPEAK',{}],['PASS',{}],['BATTLE',{}],['CONFIRM',{ceasefire:true}],['CANCEL',{words:'Other'}],['CONTINUE',{person:'Keeper'}]])assert.equal(await client.command(verb,input),false);
  assert.deepEqual(sent,[]);assert.deepEqual(saved,[]);
  assert.equal(await client.command('CONTINUE'),true);assert.deepEqual(client.view.parley,proposal());assert.deepEqual(sent[0].input,{});
});
test('parley recovery drops stale bypass and accepts exact empty personal decision',()=>{
  const client=new CampaignClient();client.gameId=gameId;
  const pending=commandFor(parley(),'CONFIRM',{},null,operation,gameId);
  for(const [view,stale]of [[parley(),false],[{...parley(),revision:5},true],[{phase:'HANDOFF',revision:5,seat:'p2'},true]]){
    client.pending=pending;client.view=null;client.adopt(view,gameId);assert.equal(client.pending===null,stale);
  }
  for(const [verb,input]of [['SPEAK',{}],['CONFIRM',{person:'Keeper'}],['CONTINUE',{ceasefire:true}]]){client.pending={...pending,verb,input};client.view=null;client.adopt(parley(),gameId);assert.equal(client.pending,null);}
});
test('lost personal vote reload reads opaque HANDOFF before retry without a second vote',async()=>{
  const data=new Map(),storage={getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)};
  const sent=[];let current=parley(),lose=false;
  const fetcher=async(_,request)=>{
    const body=JSON.parse(request.body);sent.push(body);
    if(body.verb==='CONFIRM'){current={phase:'HANDOFF',revision:5,seat:'p2'};if(lose){lose=false;throw Error('lost response');}}
    else if(body.verb==='REVEAL')current={...vote(),revision:6};
    return{ok:true,status:200,json:async()=>({status:200,view:current,gameId})};
  };
  const first=new CampaignClient({storage,fetcher});assert.equal(await first.resume(),true);lose=true;
  assert.equal(await first.command('CONFIRM'),false);assert.ok(first.pending);
  const restored=new CampaignClient({storage,fetcher});assert.equal(await restored.retry(),true);
  assert.deepEqual(restored.view,{phase:'HANDOFF',revision:5,seat:'p2'});assert.equal(restored.pending,null);
  assert.equal(sent.filter(body=>body.verb==='CONFIRM').length,1);
  assert.equal(await restored.command('REVEAL'),true);assert.equal(restored.view.parley.kind,'TRUCE_VOTE');assert.equal(restored.view.seat,'p2');
});
test('uncommitted lost confirmation retries identical persisted operation after reload',async()=>{
  const data=new Map(),storage={getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)};
  const sent=[];let lose=true;
  const fetcher=async(_,request)=>{const body=JSON.parse(request.body);sent.push(body);if(body.verb&&lose){lose=false;throw Error('offline');}return{ok:true,status:200,json:async()=>({status:200,view:parley(),gameId})};};
  const first=new CampaignClient({storage,fetcher});await first.resume();assert.equal(await first.command('CONFIRM'),false);
  const original=first.pending;const restored=new CampaignClient({storage,fetcher});assert.equal(await restored.retry(),true);
  assert.deepEqual(sent.filter(body=>body.verb),[original,original]);assert.equal(restored.pending,null);
});
test('parley 409 refreshes canonical recipient and words without replacing the personal choice',async()=>{
  const sent=[];let conflict=false;
  const fetcher=async(_,request)=>{const body=JSON.parse(request.body);sent.push(body);if(body.verb){conflict=true;return{ok:false,status:409};}return{ok:true,status:200,json:async()=>({status:200,view:{...parley(),revision:conflict?5:4,parley:{...proposal(),words:conflict?'Please stop fighting.':proposal().words,ceasefire:conflict}},gameId})};};
  const client=new CampaignClient({fetcher});await client.resume();assert.equal(await client.command('CONFIRM'),false);
  assert.equal(client.view.revision,5);assert.equal(client.view.parley.words,'Please stop fighting.');assert.equal(client.pending,null);assert.equal(sent.filter(body=>body.verb).length,1);
});
