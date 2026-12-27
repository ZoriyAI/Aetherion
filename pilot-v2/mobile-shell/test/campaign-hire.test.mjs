import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
const operation='a'.repeat(32),gameId='b'.repeat(32),contact='service:'+'c'.repeat(32);
const sheet={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const base=()=>({phase:'PLAY',revision:4,seat:'p1',company:{starter:'p1',premise:'World',heroes:[{seat:'p1',character:'One',basis:'FIGHTER'},{seat:'p2',character:'Two',basis:'ROGUE'}]},world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},sheet});
const offer=(rate='SKILLED')=>({kind:'HIRE',contact,witness:'Recommender from another place',person:'Boat owner',work:'Pilot the boat',asset:rate==='UNTRAINED'?'':'Their river boat',rate,priceCp:{SKILLED:200,UNTRAINED:20,FAVOR:0}[rate]});
const hiring=(rate='SKILLED')=>({...base(),purseCp:500,activity:offer(rate)});
const input=()=>({contact,priceCp:200});
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
test('HIRE accepts its exact private projection, optional asset and free help without a purse',()=>{
  for(const rate of ['SKILLED','UNTRAINED','FAVOR']){const view=hiring(rate);assert.equal(validateCampaignView(view),view);}
  const free={...base(),activity:{...offer('FAVOR'),asset:''}};assert.equal(validateCampaignView(free),free);
  assert.deepEqual(commandFor(free,'CONFIRM',{contact,priceCp:0},null,operation).input,{contact,priceCp:0});
});
test('HIRE rejects malformed contacts, rates, amounts, descriptions and unrelated private fields',()=>{
  for(const patch of [{contact:'service:'+'C'.repeat(32)},{contact:'resident:opening'},{contact:null},{witness:''},{witness:7},{person:' '},{person:'x'.repeat(61)},{work:''},{work:'x'.repeat(121)},{asset:null},{asset:'x'.repeat(81)},{rate:'BOAT'},{rate:null},{priceCp:20},{priceCp:-1},{priceCp:'200'},{priceCp:200.5},{priceCp:null},{secret:'other hero'},{client:'hero:p2'},{seller:'resident:opening'},{weapon:'weapon:dagger'},{group:{}}])invalid({...hiring(),activity:{...offer(),...patch}});
  for(const patch of [{sheet:null},{purseCp:undefined},{purseCp:null},{rest:{}},{rally:{}},{plan:{}},{pack:{offer:{}}}])invalid({...hiring(),...patch});
  for(const phase of ['HANDOFF','DRAFT','REJECTED'])invalid({...hiring(),phase});
});
test('HIRE permits only exact original contact and price confirmation, empty cancel or continue',()=>{
  const command=commandFor(hiring(),'CONFIRM',input(),null,operation,gameId);assert.deepEqual(validateRecovery(command),command);
  for(const [verb,value]of [['CONFIRM',null],['CONFIRM',{}],['CONFIRM',{...input(),priceCp:20}],['CONFIRM',{...input(),contact:'service:'+'d'.repeat(32)}],['CONFIRM',{...input(),person:'Boat owner'}],['CANCEL',{contact}],['CONTINUE',{contact}],['PASS',{next:'p2'}],['SPEAK',{}],['SHEET',sheet]])assert.throws(()=>commandFor(hiring(),verb,value,null,operation),/INVALID_COMMAND/);
  for(const value of [{contact},{contact,priceCp:'200'},{...input(),asset:'boat'},{contact:'service:'+'C'.repeat(32),priceCp:200}])assert.throws(()=>validateRecovery({...command,input:value}),/INVALID_RECOVERY/);
  for(const view of [base(),{...hiring(),purseCp:199},{...hiring(),activity:null}])assert.throws(()=>commandFor(view,'CONFIRM',input(),null,operation),/INVALID_COMMAND/);
  for(const verb of ['CANCEL','CONTINUE'])assert.deepEqual(commandFor(hiring(),verb,{},null,operation).input,{});
});
test('HIRE pending identity survives an unchanged reload but drops changed offer, wallet and handoff',()=>{
  const client=new CampaignClient();client.gameId=gameId;const pending=commandFor(hiring(),'CONFIRM',input(),null,operation,gameId);
  for(const [view,stale]of [[hiring(),false],[{...hiring(),activity:{...offer(),contact:'service:'+'d'.repeat(32)}},true],[{...hiring(),activity:{...offer('UNTRAINED')}},true],[{...hiring(),activity:null},true],[{...hiring(),purseCp:199},true],[{phase:'HANDOFF',revision:4,seat:'p2'},true],[{...hiring(),revision:5},true]]){client.pending=pending;client.view=null;client.adopt(view,gameId);assert.equal(client.pending===null,stale);}
  for(const value of [{}, {...input(),person:'forged'}]){client.pending={...pending,input:value};client.view=null;client.adopt(hiring(),gameId);assert.equal(client.pending,null);}
  for(const key of ['activity','contact','person','purseCp','answer'])invalid({phase:'HANDOFF',revision:5,seat:'p2',[key]:key==='activity'?offer():'private'});
});
test('HIRE client sends no command on insufficient funds and only one operation while pending',async()=>{
  let finish;const sent=[];const current=hiring();
  const client=new CampaignClient({fetcher:async(_,request)=>{sent.push(JSON.parse(request.body));await new Promise(resolve=>{finish=resolve;});return {ok:true,status:200,json:async()=>({status:200,view:current,gameId})};}});
  client.loaded=true;client.gameId=gameId;client.view={...current,purseCp:199};
  for(const [verb,value]of [['CONFIRM',input()],['CONFIRM',{}],['PASS',{next:'p2'}],['CANCEL',{contact}]]){assert.equal(await client.command(verb,value),false);assert.equal(client.pending,null);}assert.equal(sent.length,0);
  client.view=current;const waiting=client.command('CONFIRM',input());assert.equal(sent.length,1);assert.deepEqual(sent[0].input,input());
  assert.equal(await client.command('CONFIRM',input()),false);assert.equal(await client.command('CANCEL'),false);finish();assert.equal(await waiting,true);assert.equal(client.pending,null);
});
test('lost HIRE response recovers canonical handoff before retry without another payment request',async()=>{
  const sent=[],stored=new Map();let lose=true;
  const storage={getItem:key=>stored.get(key),setItem:(key,value)=>stored.set(key,value)};
  const fetcher=async(_,request)=>{const body=JSON.parse(request.body);sent.push(body);if(body.operation&&lose){lose=false;throw Error('response lost');}return {ok:true,status:200,json:async()=>({status:200,gameId,view:{phase:'HANDOFF',revision:5,seat:'p2'}})};};
  const client=new CampaignClient({fetcher,storage});client.loaded=true;client.gameId=gameId;client.view=hiring();
  assert.equal(await client.command('CONFIRM',input()),false);assert.deepEqual(client.pending.input,input());
  const reloaded=new CampaignClient({fetcher,storage});assert.equal(await reloaded.retry(),true);assert.equal(reloaded.pending,null);assert.equal(sent.length,2);assert.deepEqual(sent[1],{});assert.equal(reloaded.view.phase,'HANDOFF');assert.equal(storage.getItem('p2campaignOperation'),'null');
});

test('last hire persists for its reader only, including an expired agreement',()=>{
  const lastHire={person:'Owner',work:'Row',priceCp:200,remainingMinutes:1440};
  for (const remainingMinutes of [1440,0]) validateCampaignView({...base(),lastHire:{...lastHire,remainingMinutes}});
  invalid({phase:'HANDOFF',revision:8,seat:'p2',lastHire});
  invalid({...hiring('UNTRAINED'),activity:{...offer('UNTRAINED'),asset:'Rowboat'}});
  for(const change of [{person:''},{priceCp:500},{remainingMinutes:-1},{remainingMinutes:1441},{contact}])
    invalid({...base(),lastHire:{...lastHire,...change}});
});
