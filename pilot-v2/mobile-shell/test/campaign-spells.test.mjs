import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {sheetInput} from '../src/browser/campaign-sheet.mjs';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const healing = 'spell:healing-word', fire = 'spell:fire-bolt', operation = 'a'.repeat(32);
const sheet = {strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,
  classSkills:['MEDICINE','PERSUASION'],expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'THAUMATURGE'};
const base = () => ({phase:'PLAY',revision:5,seat:'p1',company:{starter:'p1',premise:'World',heroes:[
  {seat:'p1',character:'Healer',basis:'CLERIC'},{seat:'p2',character:'Ally',basis:'WIZARD'}]},
  world:{place:'Place',person:'Keeper',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{}});
const runtime = {currentHp:11,maxHp:11,tempHp:0,death:{successes:0,failures:0,stable:false,dead:false},conditions:[],exhaustion:0,
  slots:[{circle:1,used:0,maximum:2,shortRestRecovery:0}],concentration:null,resources:[],movementLeft:30,availableHitDice:[8],lastLongRest:null};
const battle = () => ({...base(),sheet,spellOptions:[],selectedSpells:[healing],runtime,battle:{next:'p1',reaction:false,ended:false,
  round:1,distance:5,canAct:true,canMove:true,hit:null,damage:null,healed:null,dice:[],person:'Keeper',acting:'p1',
  members:[{id:'p1',name:'Healer',x:0,y:0,down:false},{id:'p2',name:'Ally',x:0,y:-5,down:true},
    {id:'resident:opening',name:'Keeper',x:5,y:0,down:false}],legal:['HEALING_WORD:p2','END_TURN']}});
const invalid = view => assert.throws(() => validateCampaignView(view),/INVALID_RESPONSE/);

test('spell projection preserves legacy views and admits paired first-sheet choices or committed choices only in PLAY',() => {
  for (const view of [base(),{...base(),spellOptions:[],selectedSpells:[]},
    {...base(),spellOptions:[healing],selectedSpells:[]},{...base(),sheet,spellOptions:[],selectedSpells:[fire]}]) {
    assert.equal(validateCampaignView(view),view);
  }
  for (const patch of [{spellOptions:[]},{selectedSpells:[]},{spellOptions:null,selectedSpells:[]},
    {spellOptions:[],selectedSpells:null},{spellOptions:{},selectedSpells:[]},{spellOptions:[healing,healing],selectedSpells:[]},
    {spellOptions:[42],selectedSpells:[]},{spellOptions:['Healing Word'],selectedSpells:[]},
    {spellOptions:['spell:healing-word:extra'],selectedSpells:[]},{spellOptions:[],selectedSpells:[healing,healing]},
    {spellOptions:[],selectedSpells:['spell:']},{spellOptions:[healing],selectedSpells:[healing]},
    {sheet,spellOptions:[healing],selectedSpells:[]}]) invalid({...base(),...patch});
  for (const phase of ['DRAFT','REJECTED','HANDOFF']) for (const patch of [{spellOptions:[]},{selectedSpells:[]},{spellOptions:[],selectedSpells:[]}]) {
    invalid(phase === 'HANDOFF' ? {phase,revision:6,seat:'p2',...patch} : {...base(),phase,...patch});
  }
});
test('targeted spell orders preserve colon-containing identities and require projected battle members',() => {
  for (const order of ['HEALING_WORD:p1','HEALING_WORD:p2','FIRE_BOLT:resident:opening']) {
    const view=battle();view.battle.legal=[order];assert.equal(validateCampaignView(view),view);
    assert.deepEqual(commandFor(view,'BATTLE',{order},null,operation).input,{order});
  }
  for (const order of ['HEALING_WORD','FIRE_BOLT','HEALING_WORD:','FIRE_BOLT:resident:opening:extra',
    'FIRE_BOLT:resident:third','HEALING_WORD:p3','FIRE_BOLT:resident:fourth','HEALING_WORD:p2:extra']) {
    const view=battle();view.battle.legal=[order];invalid(view);
  }
  const view=battle();delete view.battle.members;delete view.battle.acting;invalid(view);
});
test('sheet serializer and envelope omit neutral spells, reject empty or foreign choices, preserve separate legacy preparation',() => {
  assert.equal(Object.hasOwn(sheetInput({...sheet,spells:[]},[healing]),'spells'),false);
  assert.equal(Object.hasOwn(sheetInput({...sheet,spells:[healing]}),'spells'),false);
  assert.deepEqual(sheetInput({...sheet,spells:[healing,healing,fire],preparedCureWounds:true},[healing]),
    {...sheet,spells:[healing],preparedCureWounds:true});
  const view={...base(),spellOptions:[healing],selectedSpells:[]};
  const input={...sheet,spells:[healing]};
  const envelope=commandFor(view,'SHEET',input,null,operation);
  assert.deepEqual(validateRecovery(envelope),envelope);
  for (const spells of [[],null,{},[healing,healing],[fire],['Healing Word'],[3]]) {
    assert.throws(() => commandFor(view,'SHEET',{...sheet,spells},null,operation),/INVALID_COMMAND/);
  }
  assert.throws(() => commandFor({...view,sheet},'SHEET',input,null,operation),/INVALID_COMMAND/);
  assert.throws(() => commandFor(base(),'SHEET',input,null,operation),/INVALID_COMMAND/);
  for (const spells of [[],null,[healing,healing],['Healing Word']]) {
    assert.throws(() => validateRecovery({...envelope,input:{...sheet,spells}}),/INVALID_RECOVERY/);
  }
});

class Element {
  constructor(tag) {this.tagName=tag;this.children=[];this.value='';this.attributes={};this.listeners={};}
  append(node) {if(node.parent) node.parent.children=node.parent.children.filter(item=>item!==node);this.children.push(node);node.parent=this;}
  replaceChildren() {this.children=[];this.text='';}
  set textContent(value) {this.replaceChildren();this.text=String(value);}
  get textContent() {return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(key,value) {this.attributes[key]=value;}
  setCustomValidity(value) {this.validationMessage=value;}
  addEventListener(key,fn) {(this.listeners[key]??=[]).push(fn);}
  reportValidity() {return true;}
}
const walk = node => [node,...node.children.flatMap(walk)];
const byName = (node,name) => walk(node).find(item=>item.name===name);
const buttons = node => walk(node).filter(item=>item.tagName==='button');
function context(view,locale) {
  const nodes=new Map(['campaign-sheet','campaign-actions','stage','lang','title'].map(id=>[id,new Element('div')]));
  const document={createElement:tag=>new Element(tag),documentElement:{},getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title')};
  const sent=[],ctx={document,nodes,client:{view,loaded:true},state:{locale,sheets:{p1:{...sheet}},speech:{},transfer:{},activityForm:{}},
    send:(verb,input={})=>sent.push({verb,input}),sent};
  ctx.draw=()=>renderCampaign(ctx);return ctx;
}
for (const locale of ['RU','EN']) {
  test(locale+' optional spell preparation uses only server options, survives locale changes and prunes stale choices',() => {
    const ctx=context({...base(),spellOptions:[healing],selectedSpells:[],canPrepareCure:true},locale);ctx.draw();
    const content=ctx.nodes.get('campaign-sheet');let input=byName(content,'spells');
    assert.equal(input.value,healing);assert.equal(input.checked,false);
    assert.ok(input.parent.textContent.includes(words[locale][healing]));
    assert.ok(content.textContent.includes(words[locale].spellChoiceHelp));
    assert.ok(content.textContent.includes(words[locale][healing+'Cost']));
    let form=input.parent.parent.parent;form.onsubmit({preventDefault(){}});
    assert.equal(Object.hasOwn(ctx.sent.pop().input,'spells'),false);
    input.checked=true;input.onchange();byName(content,'preparedCureWounds').checked=true;byName(content,'preparedCureWounds').onchange();
    assert.equal(ctx.sent.length,0);
    ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();input=byName(content,'spells');assert.equal(input.checked,true);
    input.parent.parent.parent.onsubmit({preventDefault(){}});
    assert.deepEqual(ctx.sent.pop().input,{...sheet,strength:16,dexterity:8,constitution:14,intelligence:10,wisdom:15,charisma:12,standardArray:[14,8,13,10,15,12],spells:[healing],preparedCureWounds:true});
    ctx.client.view.spellOptions=[];ctx.draw();assert.equal(byName(content,'spells'),undefined);
    form=walk(content).find(node=>node.tagName==='form'&&byName(node,'strength'));form.onsubmit({preventDefault(){}});
    assert.equal(Object.hasOwn(ctx.sent.pop().input,'spells'),false);
    ctx.client.view={...base(),sheet,spellOptions:[],selectedSpells:[healing]};ctx.draw();
    assert.equal(byName(content,'spells'),undefined);assert.ok(content.textContent.includes(words[ctx.state.locale].selectedSpells));
    assert.ok(content.textContent.includes(words[ctx.state.locale][healing]));
  });
  test(locale+' targeted spell controls show exact target, conditional outcome and action costs without auto-spending',() => {
    const ctx=context(battle(),locale);ctx.draw();const content=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    let control=buttons(actions).find(node=>node.textContent.startsWith(words[locale].HEALING_WORD));
    assert.ok(control.textContent.includes('Ally'));assert.ok(control.textContent.includes(words[locale].HEALING_WORDCost));
    assert.equal(control.attributes['aria-describedby'],'HEALING_WORD-cost HEALING_WORD-help');
    assert.ok(content.textContent.includes(words[locale].HEALING_WORDHelp));
    assert.equal(content.textContent.includes(words[locale].healingWordFullHp),false);
    assert.deepEqual(ctx.sent,[]);control.onclick();assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order:'HEALING_WORD:p2'}});
    ctx.client.view.battle.legal=['HEALING_WORD:p1'];ctx.draw();
    control=buttons(actions).find(node=>node.textContent.startsWith(words[locale].HEALING_WORD));
    assert.equal(control.attributes['aria-describedby'],'HEALING_WORD-cost HEALING_WORD-help healing-word-full-hp');
    assert.ok(content.textContent.includes(words[locale].healingWordFullHp));
    ctx.client.view.selectedSpells=[fire];ctx.client.view.battle.legal=['FIRE_BOLT:resident:opening'];ctx.draw();
    control=buttons(actions).find(node=>node.textContent.startsWith(words[locale].FIRE_BOLT));
    assert.ok(control.textContent.includes('Keeper'));assert.ok(control.textContent.includes(words[locale].FIRE_BOLTCost));
    assert.ok(content.textContent.includes(words[locale].FIRE_BOLTHelp));assert.equal(content.textContent.includes('resident:opening'),false);
    control.onclick();assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order:'FIRE_BOLT:resident:opening'}});
    ctx.client.view.battle={...ctx.client.view.battle,hit:false,damage:0,healed:0,legal:[]};ctx.draw();
    assert.ok(content.textContent.includes(words[locale].miss));assert.ok(content.textContent.includes(words[locale].healed));
    assert.equal(buttons(actions).some(node=>node.textContent.startsWith(words[locale].FIRE_BOLT)),false);
    ctx.client.view={phase:'HANDOFF',revision:6,seat:'p2'};ctx.draw();
    assert.equal(content.textContent.includes(words[locale][fire]),false);assert.equal(content.textContent.includes('Keeper'),false);
    assert.deepEqual(buttons(actions).map(node=>node.textContent),[words[locale].reveal]);
  });
}
test('shared-phone transfer clears draft spells and never restores the former seat selection',async () => {
  const {startCampaign}=await import('../src/browser/campaign.mjs');
  const ctx=context(base(),'EN');ctx.document.hidden=false;ctx.document.addEventListener=()=>{};
  let current={...base(),spellOptions:[healing],selectedSpells:[]};
  const host={fetch:async()=>({ok:true,status:200,json:async()=>({status:200,view:current})}),
    crypto:{getRandomValues:values=>values.fill(1)},addEventListener:()=>{}};
  const {client,state}=startCampaign(ctx.document,host);await new Promise(resolve=>setTimeout(resolve,10));
  state.sheets.p1.spells=[healing];current={phase:'HANDOFF',revision:6,seat:'p2'};await client.resume();
  assert.deepEqual(state.sheets,{});
  current={...base(),revision:7,seat:'p2',spellOptions:[fire],selectedSpells:[]};await client.resume();
  assert.equal(state.sheets.p1,undefined);assert.deepEqual(state.sheets.p2.spells,[fire]);
  assert.equal(byName(ctx.nodes.get('campaign-sheet'),'spells').checked,true);
});

test('cleric projection after ACCEPT has no weapon mastery training', () => {
  const view = {...base(), training:null, pack:null, spellOptions:[healing], selectedSpells:[]};
  assert.equal(validateCampaignView(view), view);
  invalid({...view, training:false});
  invalid({...view, phase:'DRAFT', training:null});
});
