import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCampaignView} from '../src/browser/campaign-client.mjs';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {sheetInput} from '../src/browser/campaign-sheet.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const world = {place:'City',person:'Keeper',need:'Storm',opening:'Gate',central:'Help',side:'Explore'};
const people = [{person:'Keeper',need:'Storm',down:false,wounded:false},{person:'Ferrier',need:'Bridge',down:false,wounded:true},
  {person:'Scout',need:'Map',down:true,wounded:true}];
const base = () => ({phase:'PLAY',revision:5,seat:'p1',company:{starter:'p1',premise:'City',heroes:[{seat:'p1',character:'Hero',basis:'CLERIC'}]},
  world,recent:[],decisions:{}});
const battle = {next:'p1',reaction:false,ended:false,round:1,distance:5,canAct:true,canMove:true,hit:null,damage:null,dice:[],legal:['CURE_SELF','END_TURN']};
const sheet = {strength:15,dexterity:14,constitution:13,intelligence:12,wisdom:10,charisma:8,classSkills:['MEDICINE','PERSUASION'],
  expertise:[],background:'SOLDIER',armor:null,shield:false,defense:'STANDARD',order:'THAUMATURGE'};
test('legacy views and optional scene residents remain compatible',() => {
  assert.ok(validateCampaignView(base()));
  for (const phase of ['DRAFT','PLAY']) assert.ok(validateCampaignView({...base(),phase,people}));
  assert.ok(validateCampaignView({...base(),people,activity:{kind:'DUEL',person:'Ferrier'}}));
  assert.ok(validateCampaignView({...base(),people,battle:{...battle,person:'Scout',healed:0}}));
  assert.ok(validateCampaignView({...base(),activity:{kind:'SHORT',person:null}}));
});
test('malformed resident lists, identity mismatches and ambiguous target omissions are rejected',() => {
  for (const value of [null,{},[],[...people,people[0]],[{...people[0],down:'false'}],[{...people[0],wounded:null}],
    [{...people[0],person:'Other'}],[{...people[0],need:'Other'}],[{...people[0],extra:true}],[{...people[0],need:3}]]) {
    assert.throws(() => validateCampaignView({...base(),people:value}),/INVALID_RESPONSE/);
  }
  for (const patch of [{activity:{kind:'DUEL'}},{activity:{kind:'DUEL',person:null}},
    {activity:{kind:'DUEL',person:'Unknown'}},{battle},{battle:{...battle,person:42}},{battle:{...battle,person:'Unknown'}}]) {
    assert.throws(() => validateCampaignView({...base(),people,...patch}),/INVALID_RESPONSE/);
  }
});
test('preparation and healing additions require exact public types and cannot leak into HANDOFF',() => {
  assert.ok(validateCampaignView({...base(),canPrepareCure:true}));
  assert.ok(validateCampaignView({...base(),sheet,preparedCureWounds:true,battle:{...battle,healed:null}}));
  for (const patch of [{canPrepareCure:'true'},{preparedCureWounds:1},{canPrepareCure:null},
    {battle:{...battle,healed:-1}},{battle:{...battle,healed:1.5}},{battle:{...battle,healed:'2'}}]) {
    assert.throws(() => validateCampaignView({...base(),...patch}),/INVALID_RESPONSE/);
  }
  for (const patch of [{people},{canPrepareCure:true},{preparedCureWounds:true}]) {
    assert.throws(() => validateCampaignView({phase:'HANDOFF',revision:6,seat:'p1',...patch}),/INVALID_RESPONSE/);
  }
  assert.equal(Object.hasOwn(sheetInput({...sheet,preparedCureWounds:false}),'preparedCureWounds'),false);
  assert.equal(sheetInput({...sheet,preparedCureWounds:true}).preparedCureWounds,true);
  assert.equal(Object.hasOwn(sheetInput({...sheet,preparedCureWounds:'true'}),'preparedCureWounds'),false);
});
class Element {
  constructor(tag) {this.tagName=tag; this.children=[]; this.value=''; this.listeners={};}
  append(node) {if (node.parent) node.parent.children=node.parent.children.filter(item=>item!==node); this.children.push(node); node.parent=this;}
  replaceChildren() {this.children=[]; this.text='';}
  set textContent(value) {this.replaceChildren(); this.text=String(value);}
  get textContent() {return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
  setAttribute() {}
  setCustomValidity(value) {this.validationMessage=value;}
  addEventListener(key,fn) {(this.listeners[key]??=[]).push(fn);}
  reportValidity() {return true;}
}
const walk = node => [node,...node.children.flatMap(walk)];
const byName = (node,name) => walk(node).find(item=>item.name===name);
const button = (node,label) => walk(node).find(item=>item.tagName==='button'&&item.textContent===label);
function context(view,locale) {
  const nodes = new Map(['campaign-sheet','campaign-actions','stage','lang','title'].map(id=>[id,new Element('div')]));
  const document = {createElement:tag=>new Element(tag),documentElement:{},getElementById:id=>nodes.get(id),querySelector:()=>nodes.get('title')};
  const sent=[];
  const ctx={document,nodes,client:{view,loaded:true},state:{locale,sheets:{p1:{...sheet}},speech:{},transfer:{},activityForm:{}},
    send:(verb,input={})=>sent.push({verb,input}),sent};
  ctx.draw=()=>renderCampaign(ctx);
  return ctx;
}
for (const locale of ['RU','EN']) {
  test(locale+' existing facts show every resident and exact proposed/battle person',() => {
    const ctx=context({...base(),people,activity:{kind:'DUEL',person:'Ferrier'}},locale);
    ctx.draw(); const content=ctx.nodes.get('campaign-sheet');
    assert.ok(content.textContent.includes('Ferrier'));
    assert.ok(content.textContent.includes('Bridge'));
    assert.ok(content.textContent.includes('Scout'));
    assert.ok(content.textContent.includes(words[locale].residentWounded));
    assert.ok(content.textContent.includes(words[locale].residentDown));
    const facts=walk(content).filter(item=>item.tagName==='section'&&item.className==='fact');
    assert.equal(facts.find(item=>item.textContent.startsWith(words[locale].person)).textContent.includes('Ferrier'),true);
    ctx.client.view={...base(),people,sheet,battle:{...battle,person:'Scout',healed:7}}; ctx.draw();
    assert.ok(content.textContent.includes(words[locale].healed));
    assert.ok(content.textContent.includes('7'));
    const cure=button(ctx.nodes.get('campaign-actions'),words[locale].CURE_SELF);
    assert.ok(cure); assert.deepEqual(ctx.sent,[]); cure.onclick();
    assert.deepEqual(ctx.sent,[{verb:'BATTLE',input:{order:'CURE_SELF'}}]);
    ctx.client.view.battle={...ctx.client.view.battle,ended:true,outcome:'TRUCE',legal:[]}; ctx.draw();
    assert.ok(content.textContent.includes('Scout'));
    assert.equal(button(ctx.nodes.get('campaign-actions'),words[locale].CURE_SELF),undefined);
  });
  test(locale+' preparation is an unchecked optional sheet choice, retained only while admitted',() => {
    const ctx=context({...base(),canPrepareCure:true},locale); ctx.draw();
    const content=ctx.nodes.get('campaign-sheet');
    let input=byName(content,'preparedCureWounds');
    assert.ok(input); assert.equal(input.checked,false); assert.ok(input.parent.textContent.includes(words[locale].prepareCure));
    assert.ok(content.textContent.includes(words[locale].cureCost));
    const form=input.parent.parent;
    form.onsubmit({preventDefault(){}}); assert.equal(Object.hasOwn(ctx.sent.at(-1).input,'preparedCureWounds'),false);
    input.checked=true; input.onchange(); ctx.draw(); input=byName(content,'preparedCureWounds'); assert.equal(input.checked,true);
    input.parent.parent.onsubmit({preventDefault(){}}); assert.equal(ctx.sent.at(-1).input.preparedCureWounds,true);
    ctx.client.view.canPrepareCure=false; ctx.draw(); assert.equal(byName(content,'preparedCureWounds'),undefined);
    walk(content).find(item=>item.tagName==='form'&&byName(item,'strength')).onsubmit({preventDefault(){}});
    assert.equal(Object.hasOwn(ctx.sent.at(-1).input,'preparedCureWounds'),false);
    ctx.client.view={...base(),sheet,preparedCureWounds:true}; ctx.draw();
    assert.ok(content.textContent.includes(words[locale].preparedCure)); assert.equal(byName(content,'preparedCureWounds'),undefined);
  });
}

for (const locale of ['RU','EN']) {
  test(locale+' full HP warns without removing explicit cure or casting from ASK',() => {
    const ctx=context({...base(),battle,answer:{kind:'ASK',reply:'Clarify'},runtime:{currentHp:10,maxHp:10,tempHp:0,death:{successes:0,failures:0,stable:false,dead:false},conditions:[],exhaustion:0,slots:[],concentration:null,resources:[],movementLeft:30,availableHitDice:[],lastLongRest:null}},locale);
    ctx.draw();
    assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes(words[locale].cureFullHp));
    assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes(words[locale].cureExplicit));
    assert.deepEqual(ctx.sent,[]);
    button(ctx.nodes.get('campaign-actions'),words[locale].CURE_SELF).onclick();
    assert.deepEqual(ctx.sent,[{verb:'BATTLE',input:{order:'CURE_SELF'}}]);
    ctx.client.view.runtime.currentHp=9; ctx.draw();
    assert.equal(ctx.nodes.get('campaign-sheet').textContent.includes(words[locale].cureFullHp),false);
    ctx.client.busy=true;
    const prior=ctx.nodes.get('campaign-sheet').children[0]; ctx.draw();
    assert.equal(ctx.nodes.get('campaign-sheet').children[0],prior);
  });
}
