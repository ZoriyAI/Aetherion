import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const operation = 'a'.repeat(32), gameId = 'b'.repeat(32);
const sheet = {strength:16,dexterity:12,constitution:14,intelligence:10,wisdom:10,charisma:8,
  classSkills:['ATHLETICS','PERCEPTION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'NONE'};
const base = () => ({phase:'PLAY',revision:7,seat:'p1',company:{starter:'p1',premise:'Fixture world',heroes:[
  {seat:'p1',character:'Hero',basis:'FIGHTER'}]},sheet:structuredClone(sheet),
  runtime:{currentHp:12,maxHp:12,tempHp:0,death:{successes:0,failures:0,stable:false,dead:false},conditions:[],exhaustion:0,
    slots:[],concentration:null,resources:[{pool:'SECOND_WIND',left:2,maximum:2}],movementLeft:30,availableHitDice:[10],lastLongRest:null},
  world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{}});
function battle(grouped) {
  const view=base();view.battle={next:'p1',reaction:false,ended:false,round:1,distance:5,canAct:false,canMove:true,
    hit:null,damage:null,dice:[],legal:['SECOND_WIND','END_TURN']};
  if (grouped) Object.assign(view.battle,{acting:'p1',members:[{id:'p1',name:'Hero',x:0,y:0,down:false},
    {id:'resident:opening',name:'Keeper',x:5,y:0,down:false}]});
  return view;
}
const mind = () => ({...base(),pending:{seat:'p1',words:'Test the unfamiliar mechanism',kind:'FREE'},
  plan:{skill:'ATHLETICS',ability:'STR',dc:15,onSuccess:'Open',onFailure:'Stays shut'},tacticalMind:{roll:7,dice:[7],total:12}});
function result(spent) {
  return {...base(),mindResult:{face:3,spent},lastRoll:{roll:7,dice:[7,3],total:spent?15:14,dc:15,success:spent,outcome:spent?'Open':'Stays shut'}};
}
const invalid = view => assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
const rejected = (view,verb,input={}) => assert.throws(()=>commandFor(view,verb,input,null,operation),/INVALID_COMMAND/);

test('optional wind protocol preserves legacy views and validates fighter resource bounds and ownership',()=>{
  assert.equal(validateCampaignView(base()).runtime.resources[0].left,2);
  const old=base();old.runtime.resources=[];assert.equal(validateCampaignView(old),old);
  for(const left of [0,1,2]) {const view=base();view.runtime.resources[0].left=left;assert.equal(validateCampaignView(view),view);}
  for(const patch of [{maximum:1},{maximum:3},{left:-1},{left:3},{left:0.5},{left:'1'}]) {
    const view=base();Object.assign(view.runtime.resources[0],patch);invalid(view);
  }
  const duplicate=base();duplicate.runtime.resources.push({...duplicate.runtime.resources[0]});invalid(duplicate);
  const wrong=base();wrong.company.heroes[0].basis='WIZARD';invalid(wrong);
});
test('Second Wind quiet scene accepts full HP only with exact server admission and empty command/recovery',()=>{
  const view={...base(),canSecondWind:true};assert.equal(validateCampaignView(view),view);
  assert.deepEqual(commandFor(view,'SECOND_WIND',{},null,operation).input,{});
  const saved={operation,expected:7,seat:'p1',verb:'SECOND_WIND',input:{},gameId};assert.equal(validateRecovery(saved),saved);
  for(const input of [null,[],true,{target:'p1'},{use:true}]) {
    rejected(view,'SECOND_WIND',input);assert.throws(()=>validateRecovery({...saved,input}),/INVALID_RECOVERY/);
  }
  rejected(base(),'SECOND_WIND');
  for(const canSecondWind of [false,null,undefined,1,'true']) invalid({...base(),canSecondWind});
  for(const patch of [{pending:mind().pending},{plan:mind().plan},{activity:{kind:'SHORT'}},{rest:{canSpend:false,healed:0}},
    {battle:battle(false).battle},{sheet:null},{runtime:{...base().runtime,currentHp:0}},
    {runtime:{...base().runtime,conditions:['INCAPACITATED']}},{runtime:{...base().runtime,resources:[{pool:'SECOND_WIND',left:0,maximum:2}]}}]) {
    invalid({...view,...patch});rejected({...view,...patch},'SECOND_WIND');
  }
  invalid({phase:'HANDOFF',revision:8,seat:'p1',canSecondWind:true});
});
for(const grouped of [false,true]) test((grouped?'party':'duel')+' Second Wind is an untargeted legal current-turn Bonus Action',()=>{
  const view=battle(grouped);assert.equal(validateCampaignView(view),view);
  assert.equal(commandFor(view,'BATTLE',{order:'SECOND_WIND'},null,operation).input.order,'SECOND_WIND');
  for(const order of ['SECOND_WIND:p1','SECOND_WIND:resident:opening']) invalid({...view,battle:{...view.battle,legal:[order]}});
  for(const patch of [{reaction:true},{next:'npc'},{ended:true,outcome:'TRUCE'},{legal:['SECOND_WIND','CONCENTRATION_SAVE']},
    {legal:['SECOND_WIND','DEATH_SAVE']},{legal:['SECOND_WIND']}]) invalid({...view,battle:{...view.battle,...patch}});
  rejected({...view,pending:mind().pending},'BATTLE',{order:'SECOND_WIND'});
  const noBonus=battle(grouped);noBonus.battle.legal=['END_TURN'];rejected(noBonus,'BATTLE',{order:'SECOND_WIND'});
});
test('Tactical Mind restores only a failed ordinary check with exact original d20 dice and signed total',()=>{
  const view=mind();assert.equal(validateCampaignView(view),view);
  for(const dice of [[7],[7,12]]) {view.tacticalMind.dice=dice;assert.equal(validateCampaignView(view),view);}
  const valid=mind().tacticalMind;
  for(const key of Object.keys(valid)) {const value={...valid};delete value[key];invalid({...mind(),tacticalMind:value});}
  for(const patch of [{roll:0},{roll:21},{roll:'7'},{dice:[]},{dice:[7,1,2]},{dice:[0]},{dice:[12]},
    {dice:[7,20.5]},{total:15},{total:NaN},{total:1.5},{hidden:1}]) invalid({...mind(),tacticalMind:{...valid,...patch}});
  for(const patch of [{pending:null},{plan:null},{sheet:null},{pending:{...view.pending,seat:'p2'}},
    {battle:battle(false).battle},{windResult:{face:3,healed:0}},{mindResult:{face:3,spent:false}},
    {lastRoll:result(false).lastRoll}]) invalid({...mind(),...patch});
  assert.equal(validateCampaignView({...mind(),tacticalMind:{...valid,total:-3}}).tacticalMind.total,-3);
});
test('Tactical Mind exclusively gates command creation, exact boolean recovery and CONTINUE',()=>{
  const view=mind();
  for(const use of [true,false]) {
    const command=commandFor(view,'TACTICAL_MIND',{use},null,operation,gameId);assert.equal(validateRecovery(command),command);
  }
  assert.deepEqual(commandFor(view,'CONTINUE',{},null,operation).input,{});
  for(const input of [null,[],{}, {use:1},{use:'false'},{use:true,target:'p1'}]) {
    rejected(view,'TACTICAL_MIND',input);
    assert.throws(()=>validateRecovery({operation,expected:7,seat:'p1',verb:'TACTICAL_MIND',input}),/INVALID_RECOVERY/);
  }
  for(const verb of ['ROLL','CANCEL','SPEAK','SHEET','PASS','REST_FINISH','NPC_STEP','SECOND_WIND','GEAR','GROWTH','BATTLE','FINALE']) rejected(view,verb);
  rejected(base(),'TACTICAL_MIND',{use:true});
});
test('wind and mind results validate faces, exact keys, actual healing and preserved final dice in success and failure',()=>{
  const noPool=base();noPool.runtime.resources=[];invalid({...noPool,windResult:{face:1,healed:0}});
  for(const healed of [0,4]) {
    const view={...base(),canSecondWind:true,windResult:{face:3,healed}};assert.equal(validateCampaignView(view),view);
  }
  for(const windResult of [null,undefined,{}, {face:0,healed:0},{face:11,healed:0},{face:3,healed:-1},
    {face:3,healed:0.5},{face:3,healed:0,hidden:1}]) invalid({...base(),windResult});
  for(const spent of [false,true]) {const view={...result(spent),canSecondWind:true};assert.equal(validateCampaignView(view),view);}
  for(const mindResult of [null,undefined,{}, {face:0,spent:false},{face:11,spent:false},{face:3,spent:1},{face:3,spent:false,hidden:1}]) invalid({...result(false),mindResult});
  invalid({...result(false),mindResult:{face:2,spent:false}});invalid({...result(false),mindResult:{face:3,spent:true}});
  invalid({...result(false),lastRoll:null});invalid({...result(false),lastRoll:{...result(false).lastRoll,dice:[3]}});
  invalid({phase:'HANDOFF',revision:8,seat:'p1',mindResult:{face:3,spent:false}});
});

class Element {
  constructor(tag) {this.tagName=tag;this.children=[];this.value='';this.attributes={};}
  append(node) {this.children.push(node);node.parent=this;}
  replaceChildren() {this.children=[];this.text='';}
  set textContent(value) {this.replaceChildren();this.text=String(value);}
  get textContent() {return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value) {this.attributes[key]=value;}
  setCustomValidity(value) {this.validationMessage=value;}
  addEventListener() {}
  reportValidity() {return true;}
}
const walk=node=>[node,...node.children.flatMap(walk)];
const buttons=node=>walk(node).filter(item=>item.tagName==='button');
function context(view,locale) {
  const nodes=new Map(['campaign-sheet','campaign-actions','stage','lang','title'].map(id=>[id,new Element('div')]));
  const document={createElement:tag=>new Element(tag),documentElement:{},getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title')};
  const sent=[],ctx={document,nodes,client:{view,loaded:true},state:{locale,sheets:{},speech:{},transfer:{},activityForm:{}},
    send:(verb,input={})=>sent.push({verb,input}),sent};ctx.draw=()=>renderCampaign(ctx);return ctx;
}
for(const locale of ['RU','EN']) {
  test(locale+' Second Wind uses existing sheet and both battle controls with cost, full HP warning and exact explicit sends',()=>{
    for(const grouped of [null,false,true]) {
      const view=grouped===null?{...base(),canSecondWind:true}:battle(grouped),ctx=context(view,locale),t=words[locale],before=structuredClone(view);
      ctx.draw();const root=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
      const controls=[...buttons(root),...buttons(actions)].filter(node=>node.textContent===t.SECOND_WIND);assert.equal(controls.length,1);
      assert.ok(root.textContent.includes(t[grouped===null?'windCost':'windBattleCost']));assert.ok(root.textContent.includes(t.windFullHp));
      assert.ok(controls[0].attributes['aria-describedby'].includes('second-wind-full-hp'));assert.deepEqual(ctx.sent,[]);
      controls[0].onclick();assert.deepEqual(ctx.sent.pop(),{verb:grouped===null?'SECOND_WIND':'BATTLE',input:grouped===null?{}:{order:'SECOND_WIND'}});
      assert.deepEqual(view,before);
      ctx.client.view={phase:'HANDOFF',revision:8,seat:'p1'};ctx.draw();
      for(const text of [t.SECOND_WIND,t.windFullHp,'12 / 12']) assert.equal(root.textContent.includes(text),false);
    }
  });
  test(locale+' resumed Tactical Mind shows saved check and only CONTINUE/use/decline without reroll or cancel',()=>{
    const ctx=context(mind(),locale),t=words[locale];ctx.draw();
    const root=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    assert.deepEqual(buttons(actions).map(node=>node.textContent),[t.CONTINUE,t.mindUse,t.mindDecline]);
    assert.equal(buttons(root).length,0);assert.ok(root.textContent.includes(t.mindHelp));assert.ok(root.textContent.includes('12'));assert.ok(root.textContent.includes(t.mindPending));
    assert.ok(root.textContent.includes('15'));assert.ok(root.textContent.includes('Test the unfamiliar mechanism'));assert.deepEqual(ctx.sent,[]);
    buttons(actions)[1].onclick();buttons(actions)[2].onclick();assert.deepEqual(ctx.sent,[{verb:'TACTICAL_MIND',input:{use:true}},{verb:'TACTICAL_MIND',input:{use:false}}]);
    ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.equal(ctx.sent.length,2);
    ctx.client.view={phase:'HANDOFF',revision:8,seat:'p1'};ctx.draw();assert.equal(root.textContent.includes('Test the unfamiliar mechanism'),false);
  });
  test(locale+' reports zero healing and successful/failed Tactical Mind resource result',()=>{
    const t=words[locale],ctx=context({...base(),windResult:{face:3,healed:0}},locale);ctx.draw();
    const root=ctx.nodes.get('campaign-sheet');assert.ok(root.textContent.includes(t.SECOND_WIND));assert.ok(root.textContent.includes(t.healed));
    for(const spent of [false,true]) {
      ctx.client.view=result(spent);ctx.draw();assert.ok(root.textContent.includes(t.TACTICAL_MIND));
      assert.ok(root.textContent.includes(t[spent?'mindSpent':'mindKept']));assert.ok(root.textContent.includes('7 · 3'));
    }
  });
}
test('resumed Tactical Mind clears stale cancelled/roll operations and blocks direct mutation dispatch',async()=>{
  for(const verb of ['CANCEL','ROLL','SECOND_WIND','SPEAK']) {
    const pending={operation,expected:7,seat:'p1',verb,input:{},gameId},requests=[];
    const storage={getItem:()=>JSON.stringify(pending),setItem(){}};
    const client=new CampaignClient({storage,fetcher:async(_url,options)=>{
      requests.push(JSON.parse(options.body));return {ok:true,status:200,json:async()=>({status:200,view:mind(),gameId})};
    }});
    assert.equal(await client.resume(),true);assert.equal(client.pending,null);
    for(const action of ['CANCEL','ROLL','SPEAK','SECOND_WIND']) assert.equal(await client.command(action),false);
    assert.equal(requests.length,1);
  }
});
test('lost Tactical Mind response locks pending, retry keeps exact operation and accepts committed result',async()=>{
  const requests=[],client=new CampaignClient({random:{getRandomValues:values=>values.fill(1)},fetcher:async(_url,options)=>{
    const body=JSON.parse(options.body);requests.push(body);
    if(!body.operation) return {ok:true,status:200,json:async()=>({status:200,view:mind(),gameId})};
    if(requests.length===2) throw Error('lost');
    return {ok:true,status:200,json:async()=>({status:200,view:{...result(true),revision:8},gameId})};
  }});
  assert.equal(await client.resume(),true);assert.equal(await client.command('TACTICAL_MIND',{use:true}),false);
  const pending=structuredClone(client.pending);assert.equal(await client.command('TACTICAL_MIND',{use:false}),false);
  assert.equal(await client.retry(),true);assert.deepEqual(requests[2],pending);assert.equal(client.pending,null);assert.equal(client.view.mindResult.spent,true);
});
for (const locale of ['RU','EN']) test(locale+' translates persisted skill summaries, concentration and recovery without rewriting the save',()=>{
  const view=base(), t=words[locale];
  view.answer={kind:'SCENE',reply:'ARCANA',development:'PERSUASION · 17 / 30'};
  view.runtime.concentration='spell:bless';
  view.runtime.slots=[{circle:1,used:0,maximum:1,shortRestRecovery:true},{circle:2,used:1,maximum:2,shortRestRecovery:false}];
  const snapshot=structuredClone(view),ctx=context(view,locale);ctx.draw();
  const content=ctx.nodes.get('campaign-sheet').textContent;
  for (const text of [t.PERSUASION+' · 17 / 30',t['spell:bless'],t.recovers,t.doesNotRecover,'ARCANA']) assert.ok(content.includes(text),text);
  assert.doesNotMatch(content,/PERSUASION|spell:bless|\btrue\b|\bfalse\b/);
  assert.deepEqual(view,snapshot);
  view.runtime.concentration='spell:not-in-catalog';
  view.answer.development='PERSUASION · 17 / 30?';
  ctx.draw();
  const updated=ctx.nodes.get('campaign-sheet').textContent;
  assert.ok(updated.includes(t.activeEffect));assert.ok(updated.includes(view.answer.development));
});
