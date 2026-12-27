import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
const operation='a'.repeat(32),gameId='b'.repeat(32),hire='hire:'+'c'.repeat(32);
const sheet={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const base=()=>({phase:'PLAY',revision:4,seat:'p1',company:{starter:'p1',premise:'World',heroes:[{seat:'p1',character:'One',basis:'FIGHTER'},{seat:'p2',character:'Two',basis:'ROGUE'}]},world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},sheet});
const offer=()=>({kind:'WORK',hire,person:'Private provider',work:'Arrange records',recipient:'resident:opening',beneficiary:'Keeper',words:'Help the keeper with their records.',minutes:10});
const working=()=>({...base(),pending:{seat:'p1',kind:'FREE',words:offer().words},activity:offer()});
const input=()=>({hire,recipient:'resident:opening',minutes:10});
const receipt=()=>({person:offer().person,beneficiary:'Keeper',work:offer().work,status:'RUNNING',remainingMinutes:10});
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
test('WORK exact projection preserves original words, separate provider and recipient across supported durations',()=>{
  for(const minutes of [1,10,30,60])validateCampaignView({...working(),activity:{...offer(),minutes}});
  for(const [index,recipient]of ['resident:opening','resident:second','resident:third'].entries()){
    const people=['Keeper','Weaver','Gardener'].map(person=>({person,need:'Need',wounded:false,down:false}));
    validateCampaignView({...working(),people,activity:{...offer(),recipient,beneficiary:people[index].person}});
  }
  validateCampaignView({...working(),world:{...base().world,person:'x'.repeat(600)},activity:{...offer(),beneficiary:'x'.repeat(600)}});
  validateCampaignView({...base(),lastWork:{...receipt(),beneficiary:'x'.repeat(600)}});
  validateCampaignView(base());
});
test('WORK rejects malformed fields, unrelated data, absent recipient and changed original utterance',()=>{
  for(const patch of [{hire:'hire:'+'C'.repeat(32)},{hire:'service:'+'c'.repeat(32)},{hire:null},{person:''},{person:'x'.repeat(61)},{work:' '},{work:'x'.repeat(121)},{beneficiary:'Other'},{beneficiary:null},{beneficiary:'x'.repeat(601)},{recipient:'resident:fourth'},{recipient:'resident:second'},{words:''},{words:'Another request'},{words:null},{minutes:0},{minutes:5},{minutes:61},{minutes:'10'},{minutes:1.5},{priceCp:200},{asset:'Boat'},{client:'hero:p2'},{secret:'Other hero'}])invalid({...working(),activity:{...offer(),...patch}});
  for(const key of Object.keys(offer())){const activity=offer();delete activity[key];invalid({...working(),activity});}
  for(const patch of [{sheet:null},{pending:null},{pending:{seat:'p2',kind:'FREE',words:offer().words}},{pending:{seat:'p1',kind:'QUESTION',words:offer().words}},{rest:{}},{rally:{}},{plan:{}},{parley:{}},{pack:{offer:{}}}])invalid({...working(),...patch});
  for(const phase of ['DRAFT','REJECTED','HANDOFF'])invalid({...working(),phase});
});
test('WORK commands and recovery accept exact confirmation and only empty cancellation or continuation',()=>{
  const command=commandFor(working(),'CONFIRM',input(),null,operation,gameId);assert.deepEqual(validateRecovery(command),command);
  for(const verb of ['CANCEL','CONTINUE'])assert.deepEqual(commandFor(working(),verb,{},null,operation).input,{});
  for(const value of [null,{}, {hire},{...input(),recipient:'resident:second'},{...input(),minutes:30},{...input(),hire:'hire:'+'d'.repeat(32)},{...input(),person:offer().person}])assert.throws(()=>commandFor(working(),'CONFIRM',value,null,operation),/INVALID_COMMAND/);
  for(const verb of ['CANCEL','CONTINUE','PASS','SPEAK','GEAR','SHEET'])assert.throws(()=>commandFor(working(),verb,input(),null,operation),/INVALID_COMMAND/);
  for(const value of [{hire},{recipient:'resident:opening'},{minutes:10},{...input(),minutes:'10'},{...input(),words:'forged'}])assert.throws(()=>validateRecovery({...command,input:value}),/INVALID_RECOVERY/);
  for(const view of [base(),{...working(),activity:null}])assert.throws(()=>commandFor(view,'CONFIRM',input(),null,operation),/INVALID_COMMAND/);
});
test('WORK pending survives unchanged reload but drops changed identity, duration, handoff or revision',()=>{
  const client=new CampaignClient();client.gameId=gameId;const pending=commandFor(working(),'CONFIRM',input(),null,operation,gameId);
  for(const [view,stale]of [[working(),false],[{...working(),activity:{...offer(),hire:'hire:'+'d'.repeat(32)}},true],[{...working(),activity:{...offer(),recipient:'resident:second'}},true],[{...working(),activity:{...offer(),minutes:30}},true],[{...working(),activity:null},true],[{phase:'HANDOFF',revision:4,seat:'p2'},true],[{...working(),revision:5},true]]){
    client.pending=pending;client.view=null;client.adopt(view,gameId);assert.equal(client.pending===null,stale);
  }
});
test('WORK client blocks forged recipient and duplicate clicks before transport or persistence',async()=>{
  let finish;const sent=[];
  const client=new CampaignClient({fetcher:async(_,request)=>{sent.push(JSON.parse(request.body));await new Promise(resolve=>{finish=resolve;});return {ok:true,status:200,json:async()=>({status:200,view:base(),gameId})};}});
  client.loaded=true;client.gameId=gameId;client.view=working();
  for(const [verb,value]of [['CONFIRM',{...input(),recipient:'resident:second'}],['CONFIRM',{}],['PASS',{next:'p2'}],['CANCEL',{hire}]]){assert.equal(await client.command(verb,value),false);assert.equal(client.pending,null);}assert.equal(sent.length,0);
  const waiting=client.command('CONFIRM',input());assert.equal(sent.length,1);assert.deepEqual(sent[0].input,input());
  assert.equal(await client.command('CONFIRM',input()),false);assert.equal(await client.command('CANCEL'),false);finish();assert.equal(await waiting,true);
});
test('lost WORK response rereads canonical HANDOFF and never resubmits already accepted work',async()=>{
  const sent=[],stored=new Map();let lose=true;
  const storage={getItem:key=>stored.get(key),setItem:(key,value)=>stored.set(key,value)};
  const fetcher=async(_,request)=>{const body=JSON.parse(request.body);sent.push(body);if(body.operation&&lose){lose=false;throw Error('response lost');}return {ok:true,status:200,json:async()=>({status:200,gameId,view:{phase:'HANDOFF',revision:5,seat:'p2'}})};};
  const client=new CampaignClient({fetcher,storage});client.loaded=true;client.gameId=gameId;client.view=working();
  assert.equal(await client.command('CONFIRM',input()),false);assert.deepEqual(client.pending.input,input());
  const restored=new CampaignClient({fetcher,storage});assert.equal(await restored.retry(),true);assert.equal(restored.pending,null);assert.equal(sent.length,2);assert.deepEqual(sent[1],{});assert.equal(restored.view.phase,'HANDOFF');assert.equal(storage.getItem('p2campaignOperation'),'null');
});
test('lastWork accepts all lifecycle states, coexists with lastHire and stays private behind HANDOFF',()=>{
  for(const status of ['RUNNING','DONE','INTERRUPTED'])validateCampaignView({...base(),lastWork:{...receipt(),status,remainingMinutes:status==='RUNNING'?10:0},lastHire:{person:'Provider',work:'Arrange records',priceCp:200,remainingMinutes:1400}});
  for(const patch of [{person:''},{beneficiary:null},{beneficiary:'x'.repeat(601)},{work:''},{status:'FAILED'},{status:'DONE'},{remainingMinutes:-1},{remainingMinutes:0},{remainingMinutes:61},{remainingMinutes:'10'},{hire},{words:'Private intention'},{priceCp:200}])invalid({...base(),lastWork:{...receipt(),...patch}});
  for(const lastWork of [null,[],{...receipt(),status:'DONE',remainingMinutes:1},{...receipt(),status:'INTERRUPTED',remainingMinutes:1}])invalid({...base(),lastWork});
  for(const phase of ['HANDOFF','DRAFT','REJECTED'])invalid({...base(),phase,lastWork:receipt()});
  for(const key of ['lastWork','activity','person','beneficiary','words','hire'])invalid({phase:'HANDOFF',revision:5,seat:'p2',[key]:key==='lastWork'?receipt():'private'});
});
