import test from 'node:test';
import assert from 'node:assert/strict';
import {validateCampaignView} from '../src/browser/campaign-client.mjs';
import {renderCampaign} from '../src/browser/campaign-view.mjs';
import {sheetInput} from '../src/browser/campaign-sheet.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {formKit,personLabel} from '../src/browser/campaign-forms.mjs';
import {handsControls} from '../src/browser/campaign-hands.mjs';
import {journeyOffer} from '../src/browser/campaign-journey.mjs';
import {purchaseOffer} from '../src/browser/campaign-purchase.mjs';
import {hireOffer} from '../src/browser/campaign-hire.mjs';
import {workOffer} from '../src/browser/campaign-work.mjs';
const world = {place:'City',person:'Keeper',need:'Storm',opening:'Gate',central:'Help',side:'Explore'};
const people = [{person:'Keeper',need:'Storm',down:false,wounded:false},{person:'Ferrier',need:'Bridge',down:false,wounded:true},
  {person:'Scout',need:'Map',down:true,wounded:true}];
const residentIds = ['resident:opening','resident:second','resident:third'];
const identifiedPeople = (suffix='') => people.map((person,index) => ({...person,id:residentIds[index]+suffix,role:index===2?'Surveyor':'Bridge builder'}));
test('role labels bind explicit IDs and fail closed for namesakes, mismatches and unknown targets',() => {
  const view={people:identifiedPeople(':'+ 'a'.repeat(32)),company:{heroes:[{character:'Keeper'}]}};
  assert.equal(personLabel(view,'Keeper','p1'),'Keeper');
  assert.equal(personLabel(view,'Keeper','resident:foreign'),'Keeper');
  assert.equal(personLabel(view,'Keeper','resident:second'),'Keeper');
  assert.equal(personLabel(view,'Keeper'),'Keeper');
  assert.equal(personLabel(view,'Keeper','resident:opening'),'Keeper · Bridge builder');
  assert.equal(personLabel(view,'Keeper',view.people[0].id),'Keeper · Bridge builder');
  assert.equal(personLabel(view,'Keeper','resident:opening:'+ 'b'.repeat(32)),'Keeper');
  view.people.push({...view.people[1]});
  assert.equal(personLabel(view,'Ferrier'),'Ferrier');
});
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
test('resident roles extend the whole roster atomically with stable ordered identities and a common district',() => {
  for (const phase of ['DRAFT','PLAY']) for (const suffix of ['',':'+ 'a'.repeat(32)]) {
    const residents=identifiedPeople(suffix);
    const view={...base(),phase,people:residents};
    assert.equal(validateCampaignView(view),view);
    assert.equal(view.people[0].role,view.people[1].role,'shared occupations are legal');
    assert.ok(validateCampaignView({...view,people:[{...residents[0],role:'x'.repeat(80)}]}));
  }
  for (const patch of [{id:'resident:second'},{id:'resident:opening:'+ 'A'.repeat(32)},
    {id:'resident:opening:'+ 'a'.repeat(31)},{id:'resident:opening:other'},
    {id:null},{role:''},{role:'  '},{role:null},{role:4},{role:'x'.repeat(81)},{secret:true}]) {
    const residents=identifiedPeople();residents[0]={...residents[0],...patch};
    assert.throws(()=>validateCampaignView({...base(),people:residents}),/INVALID_RESPONSE/);
  }
  for (const key of ['id','role']) for (const index of [0,1,2]) {
    const residents=identifiedPeople(); delete residents[index][key];
    assert.throws(()=>validateCampaignView({...base(),people:residents}),/INVALID_RESPONSE/);
  }
  for (const change of [residents=>residents[1]=people[1],
    residents=>residents[1].id+=':'+ 'b'.repeat(32),
    residents=>residents[1].id=residents[0].id,
    residents=>residents.reverse()]) {
    const residents=identifiedPeople();change(residents);
    assert.throws(()=>validateCampaignView({...base(),people:residents}),/INVALID_RESPONSE/);
  }
  assert.throws(()=>validateCampaignView({phase:'HANDOFF',revision:6,seat:'p1',people:identifiedPeople()}),/INVALID_RESPONSE/);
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
function offerContext(view,locale) {
  const ctx=context(view,locale), t=key=>words[locale][key];
  return {...ctx,...formKit(ctx.document,t,{}),t,sheet:ctx.nodes.get('campaign-sheet'),actions:ctx.nodes.get('campaign-actions')};
}
for (const locale of ['RU','EN']) {
  test(locale+' hero namesakes never inherit resident occupations in battle targets',() => {
    const view={...base(),people:identifiedPeople(':'+ 'a'.repeat(32)),sheet,
      company:{...base().company,heroes:[{seat:'p1',character:'Keeper',basis:'CLERIC'}]},
      battle:{...battle,person:'Keeper',acting:'p1',members:[{id:'p1',name:'Keeper',x:0,y:0,down:false},
        {id:'resident:opening',name:'Keeper',x:5,y:0,down:false}],legal:['STRIKE:resident:opening','CURE:p1','END_TURN']}};
    validateCampaignView(view);
    const ctx=context(view,locale);ctx.draw();
    const controls=walk(ctx.nodes.get('campaign-actions')).filter(node=>node.className==='target-order');
    const resident=controls.find(node=>node.textContent.startsWith(words[locale].STRIKE));
    const hero=controls.find(node=>node.textContent.startsWith(words[locale].CURE));
    assert.ok(resident.textContent.includes('Keeper · Bridge builder'));
    assert.ok(hero.textContent.includes('Keeper'));
    assert.equal(hero.textContent.includes('Bridge builder'),false);
    hero.onclick();assert.deepEqual(ctx.sent,[{verb:'BATTLE',input:{order:'CURE:p1'}}]);
  });
  test(locale+' group opponent choices show role while preserving checkbox IDs',() => {
    const view={...base(),people:identifiedPeople(':'+ 'a'.repeat(32)),activity:{kind:'DUEL',person:'Keeper',
      group:{primary:'resident:opening',options:[{id:'resident:second',name:'Ferrier'},{id:'resident:third',name:'Scout'}],invitees:[]}}};
    validateCampaignView(view);const ctx=context(view,locale);ctx.draw();
    const choices=walk(ctx.nodes.get('campaign-sheet')).filter(node=>node.name==='opponents');
    assert.deepEqual(choices.map(node=>node.value),['resident:second','resident:third']);
    assert.ok(choices[0].parent.textContent.includes('Ferrier · Bridge builder'));
    assert.ok(choices[1].parent.textContent.includes('Scout · Surveyor'));
    assert.deepEqual(ctx.sent,[]);
  });
  test(locale+' Lay on Hands identifies a resident separately from a namesake hero',() => {
    const view={...base(),people:identifiedPeople(':'+ 'a'.repeat(32)),sheet,
      company:{...base().company,heroes:[{seat:'p1',character:'Keeper',basis:'PALADIN'}]},
      runtime:{currentHp:1,death:{dead:false},conditions:[],resources:[{pool:'LAY_ON_HANDS',left:5,maximum:5}]},
      layOnHands:{left:5,maximum:5,inCombat:false,targets:[{id:'p1',name:'Keeper'},{id:'resident:opening',name:'Keeper'}]}};
    const ctx=offerContext(view,locale);ctx.state.hands={identity:'p1:5',open:true};handsControls(ctx.sheet,ctx);
    const target=byName(ctx.sheet,'target');
    assert.deepEqual(target.children.slice(1).map(node=>node.value),['p1','resident:opening']);
    assert.equal(target.children[1].textContent.includes('Bridge builder'),false);
    assert.ok(target.children[2].textContent.includes('Keeper · Bridge builder'));
    target.value='resident:opening';target.onchange();
    const points=byName(ctx.sheet,'points');points.value='1';points.oninput();
    target.parent.parent.onsubmit({preventDefault(){}});
    assert.deepEqual(ctx.sent,[{verb:'LAY_ON_HANDS',input:{target:'resident:opening',points:1,cleanse:false}}]);
  });
  test(locale+' AID BUY HIRE WORK confirmations show only the identified current resident roles',() => {
    const contact='service:'+ 'c'.repeat(32), hire='hire:'+ 'd'.repeat(32);
    const cases=[
      [{kind:'AID',person:'Ferrier',recipient:'resident:second',words:'Help'},journeyOffer,'person','confirmAid',{}],
      [{kind:'BUY',person:'Ferrier',seller:'resident:second',weapon:'weapon:dagger',priceCp:200},purchaseOffer,'seller','confirmBuy',{seller:'resident:second',weapon:'weapon:dagger',priceCp:200}],
      [{kind:'HIRE',witness:'Ferrier',person:'Keeper',contact,work:'Carry supplies',asset:'',rate:'FAVOR',priceCp:0},hireOffer,'hireWitness','confirmFavor',{contact,priceCp:0}],
      [{kind:'WORK',beneficiary:'Ferrier',recipient:'resident:second',person:'Keeper',hire,work:'Carry supplies',words:'Help',minutes:10},workOffer,'workBeneficiary','confirmWork',{hire,recipient:'resident:second',minutes:10}],
    ];
    for (const [activity,render,label,confirm,input] of cases) {
      const view={...base(),people:identifiedPeople(':'+ 'a'.repeat(32)),sheet,purseCp:500,activity};
      const ctx=offerContext(view,locale);render(ctx.sheet,ctx);
      const facts=walk(ctx.sheet).filter(node=>node.className==='fact');
      assert.ok(facts.find(node=>node.children[0].textContent===words[locale][label]).textContent.includes('Ferrier · Bridge builder'));
      if (['HIRE','WORK'].includes(activity.kind)) {
        assert.equal(facts.find(node=>node.children[0].textContent===words[locale].hirePerson).textContent.includes('Bridge builder'),false);
      }
      assert.equal(ctx.sheet.textContent.includes('resident:'),false);
      button(ctx.actions,words[locale][confirm]).onclick();assert.deepEqual(ctx.sent,[{verb:'CONFIRM',input}]);
    }
    const ctx=offerContext({...base(),people:identifiedPeople(),activity:{...cases[2][0],witness:'Unknown recommender'}},locale);
    hireOffer(ctx.sheet,ctx);assert.equal(ctx.sheet.textContent.includes('Bridge builder'),false);
  });
  test(locale+' draft keeps generated roles beside each original name and need',() => {
    const ctx=context({...base(),phase:'DRAFT',people:identifiedPeople()},locale);
    ctx.state.edits={};ctx.draw();
    const content=ctx.nodes.get('campaign-sheet').textContent;
    for (const person of identifiedPeople()) {
      assert.ok(content.includes(person.person+' · '+person.role));
      assert.ok(content.includes(person.need));
    }
    assert.equal(content.includes('resident:'),false);
    assert.deepEqual(ctx.sent,[]);
  });
  test(locale+' roles accompany names and needs and parley keeps its original recipient and command',() => {
    const residents=identifiedPeople(':'+ 'a'.repeat(32));
    const view={...base(),people:residents,battle:null,pending:null,activity:null,
      parley:{kind:'INFLUENCE',person:'Ferrier',words:'Please hear my proposal.',ceasefire:false}};
    validateCampaignView(view);
    const ctx=context({...base(),people:residents,sheet},locale);ctx.draw();
    const content=ctx.nodes.get('campaign-sheet');
    assert.ok(content.textContent.includes('Ferrier · Bridge builder'));
    assert.ok(content.textContent.includes('Bridge'));
    assert.ok(content.textContent.includes('Keeper · Bridge builder'));
    assert.ok(content.textContent.includes('Scout · Surveyor'));
    assert.equal(content.textContent.includes('resident:'),false);
    assert.deepEqual(ctx.sent,[]);
    ctx.client.view=view;ctx.draw();
    assert.ok(content.textContent.includes('Ferrier · Bridge builder'));
    button(ctx.nodes.get('campaign-actions'),words[locale].confirmParley).onclick();
    assert.deepEqual(ctx.sent,[{verb:'CONFIRM',input:{}}]);
    assert.equal(view.parley.person,'Ferrier');
  });
  test(locale+' role labels on targeted battle controls preserve canonical battle orders',() => {
    const view={...base(),people:identifiedPeople(':'+ 'a'.repeat(32)),sheet,
      battle:{...battle,person:'Keeper',acting:'p1',members:[{id:'p1',name:'Hero',x:0,y:0,down:false},
        {id:'resident:opening',name:'Keeper',x:5,y:0,down:false}],legal:['STRIKE:resident:opening','END_TURN']}};
    validateCampaignView(view);
    const ctx=context(view,locale);ctx.draw();
    const action=walk(ctx.nodes.get('campaign-actions')).find(node=>node.className==='target-order');
    assert.ok(action.textContent.includes('Keeper · Bridge builder'));
    assert.equal(action.textContent.includes('resident:'),false);
    action.onclick();
    assert.deepEqual(ctx.sent,[{verb:'BATTLE',input:{order:'STRIKE:resident:opening'}}]);
  });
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
