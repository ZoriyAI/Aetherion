import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
const operation='a'.repeat(32), gameId='b'.repeat(32);
const base=()=>({phase:'PLAY',revision:4,seat:'p1',company:{starter:'p1',premise:'Open world',heroes:[{seat:'p1',character:'One',basis:'FIGHTER'},{seat:'p2',character:'Two',basis:'ROGUE'}]},world:{place:'Harbor',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{}});
const line=()=>({seat:'p1',kind:'FREE',words:'Help gather the parcels.'});
const walk=()=>({kind:'WALK',from:'Harbor',to:'Orchard',feet:600,pace:'NORMAL',minutes:2,seconds:0,starter:'p1',returning:false});
const aid=()=>({kind:'AID',person:'Keeper',recipient:'resident:opening',words:line().words});
const walking=()=>({...base(),activity:walk(),pending:line()});
const helping=()=>({...base(),activity:aid(),pending:line()});
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
const ended={next:'p1',reaction:true,ended:true,round:1,distance:5,canAct:false,canMove:false,hit:null,damage:null,dice:[],legal:[],outcome:'TRUCE'};
test('WALK supports an optional original pending line, every revealed seat, return and an ended battle',()=>{
  for(const view of [base(),walking(),{...walking(),pending:null,seat:'p2'}, {...walking(),pending:undefined}, {...walking(),activity:{...walk(),returning:true}}, {...walking(),battle:ended}])assert.equal(validateCampaignView(view),view);
});
test('WALK strictly validates exact public route, bounded feet, exact pace duration, initiator and incompatible state',()=>{
  for(const patch of [{from:'Elsewhere'},{from:''},{to:' '},{to:'Harbor'},{feet:'600'},{feet:0},{feet:299},{feet:301},{feet:3300},{feet:600.5},{minutes:1},{minutes:'2'},{minutes:-1},{minutes:2.5},{minutes:null},{pace:'normal'},{pace:'FLY'},{pace:null},{pace:300},{pace:'FAST'},{seconds:1},{seconds:15},{seconds:60},{seconds:-1},{seconds:0.5},{seconds:'0'},{seconds:null},{starter:'p3'},{starter:'npc'},{returning:0},{secret:'hidden'},{person:'Keeper'},{group:{}},{priceCp:0}])invalid({...walking(),activity:{...walk(),...patch}});
  for(const key of Object.keys(walk())){const activity=walk();delete activity[key];invalid({...walking(),activity});}
  for(const patch of [{phase:'DRAFT'},{rest:{}},{plan:{}},{rally:{}},{pack:{offer:{}}},{battle:{...ended,ended:false}}])invalid({...walking(),...patch});
});
test('AID binds the exact current resident, original FREE line and words without accepting bonus fields',()=>{
  assert.equal(validateCampaignView(helping()).activity.kind,'AID');
  const people=[{person:'Keeper',need:'Need',down:false,wounded:false},{person:'Porter',need:'Other',down:false,wounded:false}];
  const view={...helping(),people,activity:{...aid(),person:'Porter',recipient:'resident:second'}};
  assert.equal(validateCampaignView(view),view);
  for(const patch of [{recipient:'resident:second'},{recipient:'p1'},{person:'Other'},{person:''},{words:' '},{words:'Different words'},{priceCp:0},{helper:'p1'},{hidden:'private'}])invalid({...helping(),activity:{...aid(),...patch}});
  for(const key of Object.keys(aid())){const activity=aid();delete activity[key];invalid({...helping(),activity});}
  for(const patch of [{pending:null},{pending:undefined},{pending:{...line(),seat:'p2'}},{pending:{...line(),kind:'QUESTION'}},{rest:{}},{plan:{}},{rally:{}},{battle:{...ended,ended:false}}])invalid({...helping(),...patch});
  assert.equal(validateCampaignView({...helping(),battle:ended}).activity.kind,'AID');
});
test('journey decisions contain only empty CONFIRM/CANCEL and no new command verbs',()=>{
  for(const view of [walking(),{...walking(),seat:'p2',pending:null},helping()]){
    for(const verb of ['CONFIRM','CANCEL'])assert.deepEqual(commandFor(view,verb,{},null,operation).input,{});
    for(const verb of ['CONFIRM','CANCEL'])for(const input of [{pace:'SLOW'},{seconds:45},{speed:30},{starter:'p2'},{feet:600},{minutes:2},{to:'Elsewhere'},{person:'Keeper'},{accept:true},null,[]])assert.throws(()=>commandFor(view,verb,input,null,operation),/INVALID_COMMAND/);
    for(const verb of ['PASS','SPEAK','CONTINUE','ROLL','REACT','BATTLE','GEAR','REVEAL'])assert.throws(()=>commandFor(view,verb,{},null,operation),/INVALID_COMMAND/);
  }
  assert.throws(()=>validateRecovery({operation,expected:4,seat:'p1',verb:'CANCEL',input:{to:'Elsewhere'}}),/INVALID_RECOVERY/);
});
test('journey client cannot bypass the personal decision or persist substituted route fields',async()=>{
  const sent=[];let current={...walking(),seat:'p2',pending:null};
  const client=new CampaignClient({fetcher:async(_,req)=>{sent.push(JSON.parse(req.body));return {ok:true,status:200,json:async()=>({status:200,view:current,gameId})};}});
  client.loaded=true;client.view=current;client.gameId=gameId;
  for(const [verb,input]of [['CONFIRM',{starter:'p2'}],['CANCEL',{minutes:0}],['CONFIRM',{pace:'FAST'}],['CONFIRM',{seconds:45}],['PASS',{}],['CONTINUE',{}],['REACT',{}]]){assert.equal(await client.command(verb,input),false);assert.equal(client.pending,null);}
  assert.equal(sent.length,0);
  assert.equal(await client.command('CONFIRM'),true);assert.deepEqual(sent.at(-1).input,{});
});
test('journey recovery refresh preserves exact choice, discards stale bypass and restores opaque handoff',()=>{
  const client=new CampaignClient();client.gameId=gameId;
  const pending=commandFor(walking(),'CONFIRM',{},null,operation,gameId);
  for(const [view,stale]of [[walking(),false],[{...walking(),revision:5},true],[{phase:'HANDOFF',revision:5,seat:'p2'},true]]){
    client.pending=pending;client.view=null;client.adopt(view,gameId);assert.equal(client.pending===null,stale);
  }
  for(const [verb,input]of [['SPEAK',{}],['CONFIRM',{to:'Other'}],['CANCEL',{feet:0}]]){client.pending={...pending,verb,input};client.view=null;client.adopt(walking(),gameId);assert.equal(client.pending,null);}
});
test('lost WALK vote synchronizes opaque handoff before retry and never sends the vote twice',async()=>{
  const data=new Map();const storage={getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)};
  const requests=[];let current={...walking(),activity:{...walk(),feet:300,pace:'FAST',minutes:0,seconds:45}},lose=false;
  const route=current.activity;
  const fetcher=async(_,req)=>{
    const body=JSON.parse(req.body);requests.push(body);
    if(body.verb==='CONFIRM'){
      current={phase:'HANDOFF',revision:5,seat:'p2'};
      if(lose){lose=false;throw Error('lost response');}
    }else if(body.verb==='REVEAL')current={...walking(),activity:route,revision:6,seat:'p2',pending:null};
    return {ok:true,status:200,json:async()=>({status:200,view:current,gameId})};
  };
  const first=new CampaignClient({storage,fetcher});assert.equal(await first.resume(),true);
  lose=true;assert.equal(await first.command('CONFIRM'),false);assert.ok(first.pending);
  const restored=new CampaignClient({storage,fetcher});assert.equal(await restored.retry(),true);
  assert.deepEqual(restored.view,{phase:'HANDOFF',revision:5,seat:'p2'});assert.equal(restored.pending,null);
  assert.equal(requests.filter(body=>body.verb==='CONFIRM').length,1);
  assert.equal(await restored.command('REVEAL'),true);assert.equal(restored.view.pending,null);
  assert.deepEqual(restored.view.activity,route);assert.equal(restored.view.seat,'p2');
  assert.equal(await restored.command('CANCEL',{starter:'p2'}),false);
});
test('WALK conflict rereads canonical route and clears the stale choice without replacement',async()=>{
  const sent=[];let conflict=false;
  const fetcher=async(_,req)=>{
    const body=JSON.parse(req.body);sent.push(body);
    if(body.verb){conflict=true;return{ok:false,status:409};}
    const view=conflict?{...walking(),revision:5,activity:{...walk(),to:'Mill',feet:900,minutes:3}}:walking();
    return{ok:true,status:200,json:async()=>({status:200,view,gameId})};
  };
  const client=new CampaignClient({fetcher});assert.equal(await client.resume(),true);
  assert.equal(await client.command('CONFIRM'),false);assert.equal(client.pending,null);
  assert.equal(client.view.activity.to,'Mill');assert.equal(client.view.revision,5);
  assert.equal(sent.filter(body=>body.verb).length,1);assert.equal(client.fault,'409');
});

test('WALK accepts exact duration at all three paces including zero full minutes and every second remainder',()=>{
  const cases=[['SLOW',300,1,30],['SLOW',1200,6,0],['NORMAL',300,1,0],['NORMAL',1200,4,0],['FAST',300,0,45],['FAST',600,1,30],['FAST',900,2,15],['FAST',1200,3,0],['FAST',3000,7,30]];
  for(const [pace,feet,minutes,seconds] of cases)for(const seat of ['p1','p2'])for(const returning of [false,true]){
    const view={...walking(),seat,pending:null,activity:{...walk(),pace,feet,minutes,seconds,returning}};
    assert.equal(validateCampaignView(view),view);
    for(const patch of [{minutes:minutes+1},{seconds:seconds===45?0:seconds+15},{pace:pace==='FAST'?'SLOW':'FAST'}])invalid({...view,activity:{...view.activity,...patch}});
  }
});
test('malformed WALK duration is safely rejected, logged without route contents and retried from canonical state',async()=>{
  const logs=[],old=console.error;
  console.error=(...values)=>logs.push(values.join(' '));
  let broken=true,calls=0;
  const good={...walking(),activity:{...walk(),pace:'FAST',feet:300,minutes:0,seconds:45}};
  const client=new CampaignClient({fetcher:async()=>{calls++;return {ok:true,status:200,json:async()=>({status:200,gameId,view:broken?{...good,activity:{...good.activity,seconds:15}}:good})};}});
  try {
    assert.equal(await client.resume(),false);assert.equal(client.fault,'INVALID_RESPONSE');assert.equal(client.loaded,false);assert.equal(client.view,null);
    assert.equal(await client.command('CONFIRM'),false);assert.equal(calls,1);
    assert.equal(await client.retry(),false);assert.equal(client.pending,null);assert.equal(calls,2);
    broken=false;assert.equal(await client.retry(),true);assert.deepEqual(client.view.activity,good.activity);assert.equal(calls,3);
    assert.deepEqual(logs,['[ERROR] component=CAMPAIGN event=INVALID_RESPONSE','[ERROR] component=CAMPAIGN event=INVALID_RESPONSE']);
  }finally{console.error=old;}
});
