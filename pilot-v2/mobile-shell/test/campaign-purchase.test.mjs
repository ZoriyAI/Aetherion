import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {sheetInput} from '../src/browser/campaign-sheet.mjs';
const operation='a'.repeat(32),gameId='b'.repeat(32);
const sheet={strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const base=()=>({phase:'PLAY',revision:4,seat:'p1',company:{starter:'p1',premise:'World',heroes:[{seat:'p1',character:'One',basis:'FIGHTER'},{seat:'p2',character:'Two',basis:'ROGUE'}]},world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{}});
const offer=()=>({kind:'BUY',person:'Keeper',seller:'resident:opening',weapon:'weapon:dagger',priceCp:200});
const buying=()=>({...base(),sheet,purseCp:500,activity:offer()});
const input=()=>({seller:'resident:opening',weapon:'weapon:dagger',priceCp:200});
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
test('money is omitted in legacy saves, strict and nonnegative in owner PLAY, never in handoff',()=>{
  for(const view of [base(),{...base(),startingGold:{classCp:15500,backgroundCp:5000}},{...base(),sheet,purseCp:0},buying(),{...buying(),purseCp:0}])assert.equal(validateCampaignView(view),view);
  for(const value of [null,undefined,{},0,{classCp:0},{classCp:0,backgroundCp:-1},{classCp:0,backgroundCp:1.1},{classCp:Number.MAX_SAFE_INTEGER+1,backgroundCp:0},{classCp:'5',backgroundCp:0},{classCp:0,backgroundCp:0,secret:'hidden'}])invalid({...base(),startingGold:value});
  for(const value of [undefined,null,-1,0.5,'0',Number.MAX_SAFE_INTEGER+1,{}])invalid({...base(),sheet,purseCp:value});
  for(const kind of ['DUEL','SHORT','LONG']) invalid({...base(),activity:{kind,seller:'resident:opening',priceCp:200}});
  invalid({...base(),purseCp:0});invalid({...base(),sheet,startingGold:{classCp:0,backgroundCp:0}});
  for(const phase of ['DRAFT','REJECTED','HANDOFF'])for(const [key,value]of [['startingGold',{classCp:0,backgroundCp:0}],['purseCp',0]])invalid({...base(),phase,[key]:value});
});
test('BUY rejects extra private fields, unsupported weapons, missing wallets and mismatched seller/person',()=>{
  for(const patch of [{person:undefined},{person:' '},{person:undefined,seller:'resident:third'},{seller:'p2'},{seller:'resident:second'},{person:'Other'},{weapon:'weapon:unknown'},{priceCp:0},{priceCp:-1},{priceCp:'200'},{priceCp:0.1},{priceCp:Number.MAX_SAFE_INTEGER+1},{priceCp:null},{hidden:'private'},{group:{}},{buyer:'p2'}])invalid({...buying(),activity:{...offer(),...patch}});
  for(const patch of [{sheet:null},{purseCp:undefined},{purseCp:null},{rest:{}},{rally:{}},{plan:{}},{pack:{offer:{}}}])invalid({...buying(),...patch});
  const people=[{person:'Keeper',need:'Need',down:false,wounded:false},{person:'Scout',need:'Other',down:false,wounded:false}];
  const second={...buying(),people,activity:{...offer(),person:'Scout',seller:'resident:second'}};
  assert.equal(validateCampaignView(second),second);invalid({...second,activity:{...second.activity,person:'Keeper'}});
});
test('SHEET gold is explicit true only and excludes initial weapons, armor and shield',()=>{
  const view={...base(),startingGold:{classCp:15500,backgroundCp:5000}};
  for(const selection of [{},{classGold:true},{backgroundGold:true},{classGold:true,backgroundGold:true}]){
    const chosen=sheetInput({...sheet,...selection});
    for(const key of ['classGold','backgroundGold'])assert.equal(Object.hasOwn(chosen,key),selection[key]===true);
    assert.ok(validateRecovery(commandFor(view,'SHEET',chosen,null,operation)));
  }
  for(const selection of [{classGold:false},{backgroundGold:false},{classGold:null},{classGold:'true'},{classGold:true,weapon:'weapon:dagger',weaponAbility:'DEX'},{classGold:true,armor:'LEATHER'},{classGold:true,shield:true}]){
    assert.throws(()=>sheetInput({...sheet,...selection}),/INVALID_STARTING_GOLD/);
    assert.throws(()=>commandFor(view,'SHEET',{...sheet,...selection},null,operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery({operation,expected:4,seat:'p1',verb:'SHEET',input:{...sheet,...selection}}),/INVALID_RECOVERY/);
  }
  for(const other of [base(),{...view,sheet},{...view,phase:'DRAFT'}])assert.throws(()=>commandFor(other,'SHEET',{...sheet,classGold:true},null,operation),/INVALID_COMMAND/);
});
test('purchase CONFIRM contains exact original offer only and recovery rejects malformed purchase shapes',()=>{
  const command=commandFor(buying(),'CONFIRM',input(),null,operation,gameId);assert.deepEqual(validateRecovery(command),command);
  for(const patch of [{seller:'resident:second'},{weapon:'weapon:mace'},{priceCp:201},{priceCp:0},{priceCp:-1},{buyer:'p1'},{purseCp:300},{instanceId:'forged'},{speed:30},{person:'Keeper'},{priceCp:undefined}])assert.throws(()=>commandFor(buying(),'CONFIRM',{...input(),...patch},null,operation),/INVALID_COMMAND/);
  for(const malformed of [{},{seller:'resident:opening'},{weapon:'weapon:dagger'},{priceCp:200},{...input(),hidden:'private'},{...input(),priceCp:'200'},{...input(),weapon:'weapon:unknown'}]){
    assert.throws(()=>commandFor(buying(),'CONFIRM',malformed,null,operation),/INVALID_COMMAND/);
    if(Object.keys(malformed).length)assert.throws(()=>validateRecovery({...command,input:malformed}),/INVALID_RECOVERY/);
  }
  for(const view of [base(),{...buying(),purseCp:199},{...buying(),activity:{kind:'SHORT'}}])assert.throws(()=>commandFor(view,'CONFIRM',input(),null,operation),/INVALID_COMMAND/);
});
test('active purchase requires deliberate decision and insufficient funds never persist a command',async()=>{
  const sent=[];let current=buying();
  const client=new CampaignClient({fetcher:async(_,request)=>{sent.push(JSON.parse(request.body));return{ok:true,status:200,json:async()=>({status:200,view:current,gameId})};}});
  client.loaded=true;client.view=current;client.gameId=gameId;
  for(const [verb,value]of [['CONFIRM',{}],['CONFIRM',{...input(),priceCp:0}],['PASS',{next:'p2'}],['SPEAK',{}],['CANCEL',{priceCp:200}]]){assert.equal(await client.command(verb,value),false);assert.equal(client.pending,null);}
  assert.equal(sent.length,0);current={...buying(),purseCp:199};client.view=current;
  assert.equal(await client.command('CONFIRM',input()),false);assert.equal(client.pending,null);
  current=buying();client.view=current;assert.equal(await client.command('CANCEL'),true);assert.deepEqual(sent.at(-1).input,{});
  assert.equal(await client.command('CONFIRM',input()),true);assert.deepEqual(sent.at(-1).input,input());
});
test('recovery drops changed offers, missing funds, handoff and unavailable starting gold without replay',()=>{
  const client=new CampaignClient();client.gameId=gameId;const pending=commandFor(buying(),'CONFIRM',input(),null,operation,gameId);
  for(const [view,stale]of [[buying(),false],[{...buying(),activity:null},true],[{...buying(),activity:{...offer(),priceCp:201}},true],[{...buying(),purseCp:199},true],[{phase:'HANDOFF',revision:4,seat:'p2'},true],[{...buying(),revision:5},true]]){
    client.pending=pending;client.view=null;client.adopt(view,gameId);assert.equal(client.pending===null,stale);
  }
  for(const malformed of [{},{hidden:'private'}]){client.pending={...pending,input:malformed};client.view=null;client.adopt(buying(),gameId);assert.equal(client.pending,null);}
  const creation={...base(),startingGold:{classCp:15500,backgroundCp:5000}},starting=commandFor(creation,'SHEET',{...sheet,classGold:true},null,operation,gameId);
  for(const [view,stale]of [[creation,false],[base(),true],[{...base(),sheet},true]]){client.pending=starting;client.view=null;client.adopt(view,gameId);assert.equal(client.pending===null,stale);}
});
