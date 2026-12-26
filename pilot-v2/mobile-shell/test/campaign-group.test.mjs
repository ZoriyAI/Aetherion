import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
const operation = 'a'.repeat(32), gameId = 'b'.repeat(32);
const people = ['Keeper','Scout','Ferrier'].map(person => ({person,need:'Need',down:false,wounded:false}));
const base = () => ({phase:'PLAY',revision:5,seat:'p1',company:{starter:'p1',premise:'World',heroes:[{seat:'p1',character:'One'},{seat:'p2',character:'Two'}]},
  world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},people,recent:[],decisions:{}});
const group = () => ({primary:'resident:opening',options:[{id:'resident:second',name:'Scout'},{id:'resident:third',name:'Ferrier'}],invitees:['p2']});
const proposal = () => ({...base(),activity:{kind:'DUEL',person:'Keeper',group:group()}});
const rally = () => ({...base(),seat:'p2',rally:{starter:'p1',opponents:['Keeper','Scout']}});
const battle = () => ({...base(),battle:{next:'p1',reaction:false,ended:false,round:1,distance:5,canAct:true,canMove:true,hit:null,damage:null,dice:[],person:'Keeper',
  members:[{id:'p1',name:'One',x:0,y:0,down:false},{id:'p2',name:'Two',x:0,y:-5,down:false},{id:'resident:opening',name:'Keeper',x:5,y:0,down:false}],acting:'p1',legal:['STRIKE:resident:opening','CURE:p2','END_TURN']}});
const invalid = view => assert.throws(() => validateCampaignView(view),/INVALID_RESPONSE/);
const response = view => ({ok:true,status:200,json:async () => ({status:200,view,gameId})});

test('group proposal validates exact resident identity and invitation references',() => {
  assert.ok(validateCampaignView(proposal()));
  const mutations = [g => g.primary='resident:foreign',g => g.primary='p1',g => g.options[0].name='Ferrier',
    g => g.options[0].id='resident:opening',g => g.options.push(g.options[0]),g => g.options.push({id:'resident:fourth',name:'Other'}),
    g => g.invitees=['p1'],g => g.invitees=['p3'],g => g.invitees=['p2','p2'],g => g.invitees=[null],g => g.options=null,g => g.hidden='private'];
  for (const mutate of mutations) { const view=proposal(); mutate(view.activity.group); invalid(view); }
  invalid({...proposal(),phase:'DRAFT'});
  invalid({...proposal(),activity:{kind:'SHORT',group:group()}});
  invalid({...proposal(),people:[people[0]]});
});
test('rally validates its current recipient, public opponents and PLAY exclusivity',() => {
  assert.ok(validateCampaignView(rally()));
  for (const patch of [{starter:'p2'},{starter:'p3'},{opponents:[]},{opponents:['Unknown']},{opponents:['Keeper','Keeper']},{opponents:[null]},{hidden:true}]) {
    invalid({...rally(),rally:{...rally().rally,...patch}});
  }
  invalid({...rally(),phase:'DRAFT'}); invalid({...rally(),activity:{kind:'SHORT'}});
  invalid({...rally(),battle:battle().battle}); invalid({...rally(),plan:{skill:'ATHLETICS',ability:'STR',dc:10,onSuccess:'yes',onFailure:'no'}});
});
test('group battle validates members, acting decision owner and exact target keys',() => {
  assert.ok(validateCampaignView(battle()));
  assert.ok(validateCampaignView({...battle(),battle:{...battle().battle,next:'npc',acting:'resident:opening'}}));
  assert.ok(validateCampaignView({...battle(),battle:{...battle().battle,next:'p2',acting:'p2',reaction:true,legal:['ACCEPT','DECLINE']}}));
  const mutations = [b => b.members.push(b.members[0]),b => b.members[0].id='p3',b => b.members[0].name='Two',
    b => b.members[0].x=0.5,b => b.members[0].y='0',b => b.members[0].down=0,b => b.members[0].hp=9,
    b => b.acting='p3',b => b.acting='p2',b => b.acting='resident:opening',b => b.next='p3',
    b => b.legal=['STRIKE:resident:third'],b => b.legal=['CURE:p3'],b => b.legal=['STRIKE:resident:opening:extra'],
    b => b.legal=['SPELL:p2'],b => b.legal=['CURE:'],b => delete b.acting,b => delete b.members];
  for (const mutate of mutations) { const view=battle(); mutate(view.battle); invalid(view); }
  invalid({...battle(),phase:'DRAFT'});
  for (const key of ['rally','activity','battle','members','acting']) invalid({phase:'HANDOFF',revision:6,seat:'p2',[key]:null});
});
test('group confirmation never sends an empty, duplicate or foreign composition',() => {
  const view=proposal();
  assert.deepEqual(commandFor(view,'CONFIRM',{speed:30},null,operation).input,{speed:30});
  assert.deepEqual(commandFor(view,'CONFIRM',{speed:35,opponents:['resident:opening','resident:third']},null,operation).input.opponents,['resident:opening','resident:third']);
  for (const opponents of [[],['resident:second'],['resident:opening','resident:opening'],['resident:opening','p2'],['resident:opening','resident:foreign']]) {
    assert.throws(() => commandFor(view,'CONFIRM',{speed:30,opponents},null,operation),/INVALID_COMMAND/);
  }
  view.activity.group.invitees=[];
  assert.throws(() => commandFor(view,'CONFIRM',{speed:30,opponents:['resident:opening']},null,operation),/INVALID_COMMAND/);
});
test('active rally accepts only explicit join choices and CONTINUE; handoff accepts only empty REVEAL',async () => {
  const sent=[]; const client=new CampaignClient({fetcher:async (_,request) => {sent.push(JSON.parse(request.body));return response(rally());}});
  client.loaded=true;client.view=rally();client.gameId=gameId;
  for (const [verb,input] of [['SPEAK',{}],['PASS',{}],['CANCEL',{}],['BATTLE',{order:'END_TURN'}],['REVEAL',{}],
    ['CONFIRM',{}],['CONFIRM',{join:true}],['CONFIRM',{join:true,speed:25}],['CONFIRM',{join:false,speed:30}],['CONFIRM',{join:true,speed:30,other:true}]]) {
    assert.equal(await client.command(verb,input),false);assert.equal(client.pending,null);
  }
  assert.equal(sent.length,0);
  for (const input of [{join:true,speed:30},{join:false}]) {assert.equal(await client.command('CONFIRM',input),true);assert.deepEqual(sent.at(-1).input,input);}
  assert.equal(await client.command('CONTINUE'),true);assert.deepEqual(sent.at(-1).input,{});
  client.view={phase:'HANDOFF',revision:6,seat:'p2'};
  for (const verb of ['CONTINUE','CONFIRM','PASS','BATTLE']) assert.equal(await client.command(verb),false);
  assert.equal(await client.command('REVEAL',{extra:true}),false);
});
test('CONTINUE requires PLAY and empty input, retains operation identity and never starts on reload',async () => {
  for (const view of [null,{phase:'DRAFT',revision:1,seat:'p1'},{phase:'HANDOFF',revision:5,seat:'p1'}]) assert.throws(() => commandFor(view,'CONTINUE',{},'p1',operation),/INVALID_COMMAND/);
  const pending=commandFor(battle(),'CONTINUE',{},null,operation,gameId);
  assert.deepEqual(validateRecovery(pending),pending);
  assert.throws(() => commandFor(base(),'CONTINUE',{join:false},null,operation),/INVALID_COMMAND/);
  assert.throws(() => validateRecovery({...pending,input:{speed:30}}),/INVALID_RECOVERY/);
  const values=new Map([['p2campaignOperation',JSON.stringify(pending)]]), sent=[];
  const storage={getItem:key => values.get(key),setItem:(key,value) => values.set(key,value)};
  const client=new CampaignClient({storage,fetcher:async (_,request) => {sent.push(JSON.parse(request.body));return response(sent.length === 1 ? battle() : {...battle(),revision:6});}});
  assert.equal(await client.resume(),true);assert.deepEqual(sent,[{}]);assert.deepEqual(client.pending,pending);
  assert.equal(await client.retry(),true);assert.deepEqual(sent[1],pending);assert.equal(client.pending,null);
  assert.equal(await client.resume(),true);assert.deepEqual(sent[2],{});
});
