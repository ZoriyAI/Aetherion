import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {sheetInput} from '../src/browser/campaign-sheet.mjs';
const operation = 'a'.repeat(32);
const base = () => ({phase:'PLAY',revision:4,seat:'p1',company:{starter:'p1',premise:'World',heroes:[
  {seat:'p1',character:'One',basis:'FIGHTER'},{seat:'p2',character:'Two',basis:'ROGUE'}]},
  world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{}});
const pack = () => ({items:[{instanceId:'issued-one',id:'weapon:dagger',ability:'DEX',finesse:true,held:true},
  {instanceId:'issued-two',id:'weapon:mace',ability:'STR',finesse:false,held:false}],recipients:[{seat:'p2',name:'Two'}],offer:null});
const training = () => ({limit:2,options:[{id:'weapon:dagger',mastery:'NICK'},{id:'weapon:mace',mastery:'SAP'},
  {id:'weapon:shortsword',mastery:'VEX'}],selected:[]});
const offered = () => ({...base(),pack:{...pack(),offer:{from:'p2',name:'Two',instanceId:'issued-offer',id:'weapon:shortsword'}}});
const battle = () => ({...base(),battle:{next:'p1',reaction:false,ended:false,round:1,distance:5,canAct:true,canMove:true,
  hit:null,damage:null,dice:[],members:[{id:'p1',name:'One',x:0,y:0,down:false,prone:false},
    {id:'resident:opening',name:'Keeper',x:5,y:0,down:false,prone:true}],acting:'p1',
  legal:['WEAPON:resident:opening','SAP:resident:opening','VEX:resident:opening','SLOW:resident:opening',
    'TOPPLE:resident:opening','PUSH5:resident:opening','PUSH10:resident:opening'],
  effects:[{source:'p1',target:'resident:opening',mastery:'VEX'}]}});
const invalid = view => assert.throws(() => validateCampaignView(view),/INVALID_RESPONSE/);

test('optional carried weapons and mastery training keep old projections compatible and validate exact identities',() => {
  for (const view of [base(),{...base(),pack:null},{...base(),pack:pack(),training:training()},offered(),battle()]) assert.equal(validateCampaignView(view),view);
  const packChanges = [p => p.items[0].ability=null,p => p.items[1].ability='DEX',p => p.items[0].finesse='true',
    p => p.items[0].held=1,p => p.items[1].held=true,p => p.items.push(p.items[0]),p => p.items[0].hidden='private',
    p => p.recipients[0].seat='p1',p => p.recipients[0].name='One',p => p.recipients.push(p.recipients[0]),
    p => p.offer=undefined,p => p.offer={from:'p2',name:'One',instanceId:'foreign',id:'weapon:dagger'}];
  for (const change of packChanges) {const p=pack();change(p);invalid({...base(),pack:p});}
  for (const patch of [{limit:0},{limit:1.5},{selected:['weapon:dagger','weapon:mace','weapon:shortsword']},
    {selected:['weapon:dagger','weapon:dagger']},{selected:['weapon:foreign']},{options:[{id:'weapon:dagger',mastery:'UNKNOWN'}]},
    {options:[{id:'weapon:dagger',mastery:'NICK',hidden:true}]},{selected:null},{extra:true}]) invalid({...base(),training:{...training(),...patch}});
  for (const key of ['pack','training']) invalid({phase:'HANDOFF',revision:5,seat:'p2',[key]:null});
});
test('GEAR commands use own exact instances, explicit legal ability and known recipient; recovery retains the command',() => {
  const view = {...base(),pack:pack()};
  for (const input of [{action:'STOW',instanceId:'issued-one'},{action:'EQUIP',instanceId:'issued-two',ability:'STR'},
    {action:'EQUIP',instanceId:'issued-one',ability:'DEX'},{action:'OFFER',instanceId:'issued-two',to:'p2'}]) {
    const command=commandFor(view,'GEAR',input,null,operation);
    assert.deepEqual(validateRecovery(command),command); assert.deepEqual(command.input,input);
  }
  const rejected = [{action:'STOW',instanceId:'issued-two'},{action:'EQUIP',instanceId:'issued-two',ability:'DEX'},
    {action:'EQUIP',instanceId:'issued-one'},{action:'OFFER',instanceId:'issued-one',to:'p1'},
    {action:'OFFER',instanceId:'issued-one',to:'p3'},{action:'STOW',instanceId:'foreign'},
    {action:'ACCEPT',instanceId:'issued-one'},{action:'STOW',instanceId:'issued-one',hidden:true}];
  for (const input of rejected) assert.throws(() => commandFor(view,'GEAR',input,null,operation),/INVALID_COMMAND/);
  for (const patch of [{pack:null},{pending:{}},{activity:{kind:'SHORT'}},{rest:{}},{battle:battle().battle}]) {
    assert.throws(() => commandFor({...view,...patch},'GEAR',{action:'STOW',instanceId:'issued-one'},null,operation),/INVALID_COMMAND/);
  }
  const malformed=commandFor(view,'GEAR',{action:'STOW',instanceId:'issued-one'},null,operation);
  assert.throws(() => validateRecovery({...malformed,input:{...malformed.input,ability:'STR'}}),/INVALID_RECOVERY/);
});
test('incoming offer admits only exact accept/decline and empty CONTINUE without issuing unrelated commands',async () => {
  const view=offered(), sent=[];
  const client=new CampaignClient({fetcher:async (_,request) => {sent.push(JSON.parse(request.body));return {ok:true,status:200,json:async () => ({status:200,view})};}});
  client.loaded=true;client.view=view;
  for (const [verb,input] of [['SPEAK',{}],['PASS',{}],['CANCEL',{}],['BATTLE',{order:'END_TURN'}],
    ['GEAR',{action:'STOW',instanceId:'issued-one'}],['GEAR',{action:'ACCEPT',instanceId:'foreign'}]]) {
    assert.equal(await client.command(verb,input),false); assert.equal(client.pending,null);
    assert.throws(() => commandFor(view,verb,input,null,operation),/INVALID_COMMAND/);
  }
  for (const action of ['ACCEPT','DECLINE']) {
    assert.equal(await client.command('GEAR',{action,instanceId:'issued-offer'}),true);
    assert.equal(sent.at(-1).input.action,action);
  }
  assert.equal(await client.command('CONTINUE'),true);
});
test('target mastery orders, reaction options and timed effects validate members without allowing unrelated identities',() => {
  assert.ok(validateCampaignView(battle()));
  const reactions={...battle(),battle:{...battle().battle,reaction:true,legal:['ACCEPT','ACCEPT_WEAPON','ACCEPT_SAP','ACCEPT_SLOW','ACCEPT_VEX','ACCEPT_TOPPLE','DECLINE']}};
  assert.ok(validateCampaignView(reactions));
  const topple=commandFor(reactions,'REACT',{accept:true,weapon:true,mastery:'TOPPLE'},null,operation);
  assert.deepEqual(validateRecovery(topple),topple);
  assert.deepEqual(topple.input,{accept:true,weapon:true,mastery:'TOPPLE'});
  for (const patch of [{legal:['NICK:resident:opening']},{legal:['SAP:resident:third']},{legal:['TOPPLE:foreign']},
    {effects:[{source:'p2',target:'resident:opening',mastery:'VEX'}]},{effects:[{source:'p1',target:'resident:opening',mastery:'PUSH'}]},
    {effects:[{source:'p1',target:'resident:opening',mastery:'SAP',hidden:true}]}]) invalid({...battle(),battle:{...battle().battle,...patch}});
  const prone=battle();prone.battle.members[0].prone='true';invalid(prone);
});
test('SHEET omits absent or empty mastery selection and includes only distinct explicit choices',() => {
  const minimal={};
  assert.equal(Object.hasOwn(sheetInput(minimal),'masteries'),false);
  assert.equal(Object.hasOwn(sheetInput({masteries:[]}),'masteries'),false);
  assert.deepEqual(sheetInput({masteries:['weapon:mace','weapon:dagger','weapon:mace']}).masteries,['weapon:mace','weapon:dagger']);
});
