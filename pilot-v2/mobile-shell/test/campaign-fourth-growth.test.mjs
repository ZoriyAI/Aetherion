import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {growthInput,growthDecision,growthRecord} from '../src/browser/campaign-growth.mjs';
import {focusStock} from '../src/browser/campaign-focus-contract.mjs';
import {handsDecision} from '../src/browser/campaign-hands-contract.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const operation='a'.repeat(32),gameId='b'.repeat(32);
function view(mode='CHOOSE') {
  const options=[
    {abilities:['STR','STR'],scoresBefore:[15,15],scoresAfter:[17,17],fixedGain:37,rollGains:[31,32,33,34,35,36,37,38,39,40],armorClass:17},
    {abilities:['DEX','CON'],scoresBefore:[14,13],scoresAfter:[15,14],fixedGain:47,rollGains:[41,42,43,44,45,46,47,48,49,50],armorClass:19},
  ];
  return {phase:'PLAY',revision:10,seat:'p1',company:{starter:'p1',premise:'World',heroes:[{seat:'p1',character:'Own hero',basis:'FIGHTER'},{seat:'p2',character:'Other hero',basis:'WIZARD'}]},
    world:{place:'Place',person:'Person',need:'Need',opening:'Opening',central:'Central',side:'Side'},recent:[],decisions:{},sheet:{strength:15},
    growth:{level:mode==='EARNED'?4:3,mode:'EARNED',die:10,modifier:1,fixedGain:7,evidence:'First achievement',face:2,gain:3,
      third:{mode:'EARNED',basis:'FIGHTER',subclass:'CHAMPION',evidence:'Second achievement',face:null,gain:7,fixedGain:7,rollGains:[2,3,4,5,6,7,8,9,10,11]},
      fourth:{mode,evidence:['CHOOSE','EARNED'].includes(mode)?'Third achievement':null,options:mode==='EARNED'?[options[1]]:options,face:null,gain:mode==='EARNED'?47:null}}};
}
const invalid=value=>assert.throws(()=>validateCampaignView(value),/INVALID_RESPONSE/);
test('fourth projections retain legacy level3 and require exact new receipts for level4',()=>{
  for(const mode of ['WAIT','REVIEW','LOCKED','CHOOSE','EARNED'])validateCampaignView(view(mode));
  const legacy=view();delete legacy.growth.fourth;validateCampaignView(legacy);legacy.growth.level=4;invalid(legacy);
  for(const patch of [{level:2},{level:5},{mode:'CHOOSE'},{third:undefined}])invalid({...view(),growth:{...view().growth,...patch}});
  const ready=view(),f=ready.growth.fourth;
  for(const key of Object.keys(f)){const fourth={...f};delete fourth[key];invalid({...ready,growth:{...ready.growth,fourth}});}
  for(const patch of [{mode:'BAD'},{evidence:null},{evidence:''},{options:[...f.options,f.options[0]]},{face:1},{gain:47},{xp:2700}])
    invalid({...ready,growth:{...ready.growth,fourth:{...f,...patch}}});
  for(const patch of [{phase:'HANDOFF'},{activity:{kind:'SHORT'}},{pending:{}},{rest:{}},{sheet:null}])invalid({...ready,...patch});
  for(const mode of ['WAIT','REVIEW','LOCKED']){const v=view(mode);v.growth.fourth.options=[];validateCampaignView(v);}
});
test('fourth rejects malformed identities and values without recomputing projected mechanics',()=>{
  const v=view(),f=v.growth.fourth,option=f.options[0];
  for(const patch of [{abilities:['STR']},{abilities:['BAD','BAD']},{abilities:['CON','DEX']},{abilities:['STR','STR','STR']},
    {scoresBefore:[15]},{scoresAfter:[21,21]},{scoresBefore:[15,14]},{scoresAfter:[17,16]},{fixedGain:0},{rollGains:[1]},
    {rollGains:[0,2,3,4,5,6,7,8,9,10]},{armorClass:0},{gain:1},{class:'FIGHTER'}])
    invalid({...v,growth:{...v.growth,fourth:{...f,options:[{...option,...patch}]}}});
  const earned=view('EARNED'),e=earned.growth.fourth;
  for(const patch of [{options:[]},{options:f.options},{gain:7},{face:11},{face:1,gain:47},{evidence:null}])
    invalid({...earned,growth:{...earned.growth,fourth:{...e,...patch}}});
  earned.growth.fourth.face=1;earned.growth.fourth.gain=41;validateCampaignView(earned);
});
test('fourth sends only offered pair and method; client supplies no face or derived numbers',()=>{
  const ready=view();
  for(const abilities of [['STR','STR'],['DEX','CON']])for(const decision of ['FIXED','ROLL']){
    const input={decision,abilities};assert.equal(growthInput(input),true);assert.equal(growthDecision(ready,'GROWTH',input),true);
    const command=commandFor(ready,'GROWTH',input,null,operation,gameId);assert.deepEqual(validateRecovery(command),command);
  }
  assert.equal(growthDecision(view('REVIEW'),'GROWTH',{decision:'REVIEW'}),true);
  for(const input of [{decision:'ROLL'},{decision:'FIXED',abilities:['CHA','CHA']},{decision:'ROLL',abilities:['CON','DEX']},
    {decision:'REVIEW',abilities:['STR','STR']},{decision:'ROLL',abilities:['STR','STR'],subclass:'CHAMPION'},
    {decision:'ROLL',abilities:['STR','STR'],face:10},{decision:'FIXED',abilities:['STR','STR'],gain:37}])
    assert.throws(()=>commandFor(ready,'GROWTH',input,null,operation),/INVALID_COMMAND/);
  for(const mode of ['WAIT','LOCKED','EARNED'])assert.equal(growthDecision(view(mode),'GROWTH',{decision:'ROLL',abilities:['STR','STR']}),false);
  assert.equal(growthDecision({...ready,growth:{level:1,mode:'CHOOSE'}},'GROWTH',{decision:'ROLL',abilities:['STR','STR']}),false);
  assert.equal(growthDecision({...ready,phase:'HANDOFF'},'GROWTH',{decision:'ROLL',abilities:['STR','STR']}),false);
});
test('fourth recovery retains exact method/pair and fences earned, busy, changed offers and handoff',()=>{
  const ready=view(),command=commandFor(ready,'GROWTH',{decision:'ROLL',abilities:['DEX','CON']},null,operation,gameId);
  const client=new CampaignClient({storage:{getItem:()=>JSON.stringify(command)}});client.gameId=gameId;client.view=ready;
  assert.deepEqual(client.pending,command);assert.equal(client.isPendingStale(ready),false);
  const changed=view();changed.growth.fourth.options=[changed.growth.fourth.options[0]];
  for(const current of [view('EARNED'),view('WAIT'),{...ready,activity:{kind:'SHORT'}},{...ready,phase:'HANDOFF',seat:'p2'},{...ready,revision:11},changed])
    assert.equal(client.isPendingStale(current),true);
});
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};}
  append(node){this.children.push(node);}
  setAttribute(key,value){this.attributes[key]=value;}
  set textContent(value){this.text=String(value);this.children=[];}
  get textContent(){return (this.text??'')+this.children.map(node=>node.textContent).join(' ');}
}
const walk=node=>[node,...node.children.flatMap(walk)];
function render(current,locale){
  const parent=new Element('main'),actions=new Element('nav'),sent=[];
  const t=key=>{assert.ok(Object.hasOwn(words[locale],key),key);return words[locale][key];};
  const add=(parent,tag,text='')=>{const node=new Element(tag);node.textContent=text;parent.append(node);return node;};
  const button=(parent,key,onclick)=>{const node=add(parent,'button',t(key));node.onclick=onclick;return node;};
  growthRecord(parent,{client:{view:current},actions,add,button,t,send:(verb,input)=>sent.push({verb,input})});
  return {parent,actions,sent,t};
}
for(const locale of ['RU','EN'])test(locale+' two-tap picker offers six abilities, legal partners and a legible server preview',()=>{
  const v=view(),{parent,actions,sent,t}=render(v,locale),nodes=walk(parent);
  const first=nodes.filter(n=>n.name==='growthFirstAbility'),partners=nodes.filter(n=>n.name==='growthSecondAbility');
  const controls=walk(actions).filter(n=>n.attributes['data-action']?.startsWith('growth-fourth-'));
  assert.equal(first.length,6);assert.equal(partners.length,6);assert.ok(first.every(r=>!r.checked));assert.ok(controls.every(c=>c.disabled));
  const step=nodes.find(n=>n.id==='growth-fourth-step'),clear=nodes.find(n=>n.id==='growth-fourth-clear'),preview=nodes.find(n=>n.id==='growth-fourth-preview');
  const changeFirst=nodes.find(n=>n.id==='growth-fourth-change-first'),changeSecond=nodes.find(n=>n.id==='growth-fourth-change-second');
  const firstChoices=nodes.find(n=>n.id==='growth-fourth-first-choices'),partnerChoices=nodes.find(n=>n.id==='growth-fourth-partners');
  assert.equal(step.textContent,t('growthFourthPending'));controls[1].onclick();assert.deepEqual(sent,[]);
  first[1].onchange();assert.equal(firstChoices.hidden,true);assert.equal(partnerChoices.hidden,false);assert.ok(controls.every(c=>c.disabled));
  assert.equal(partners[0].disabled,true);assert.equal(partners[2].disabled,false);
  partners[0].onchange();assert.ok(controls.every(c=>c.disabled));
  partners[2].onchange();assert.ok(controls.every(c=>!c.disabled));assert.deepEqual(sent,[]);
  assert.equal(step.textContent,t('growthFourthReady'));assert.ok(preview.textContent.includes('+47'));assert.ok(preview.textContent.includes(': 19'));
  assert.ok(preview.textContent.replace(/\s+/g,' ').includes(t('DEX')+' · 14 → 15'));assert.ok(preview.textContent.replace(/\s+/g,' ').includes(t('CON')+' · 13 → 14'));
  assert.equal(preview.children.filter(n=>n.tagName==='p'&&n.children.some(c=>c.tagName==='strong')).length,2);
  assert.equal(partnerChoices.hidden,true);changeSecond.onclick();assert.equal(partnerChoices.hidden,false);assert.ok(controls.every(c=>c.disabled));
  partners[2].onchange();controls[1].onclick();assert.deepEqual(sent,[{verb:'GROWTH',input:{decision:'ROLL',abilities:['DEX','CON']}}]);
  changeFirst.onclick();assert.equal(firstChoices.hidden,false);assert.equal(preview.hidden,true);assert.ok(controls.every(c=>c.disabled));
  first[0].onchange();partners[0].onchange();controls[0].onclick();assert.deepEqual(sent[1],{verb:'GROWTH',input:{decision:'FIXED',abilities:['STR','STR']}});
  clear.onclick();assert.ok(controls.every(c=>c.disabled));assert.equal(preview.hidden,true);assert.ok(first.every(r=>!r.checked));
  const reload=render(view(),locale);assert.ok(walk(reload.actions).every(c=>c.tagName!=='button'||c.disabled));
  const earned=render(view('EARNED'),locale);assert.ok(earned.parent.textContent.includes('Third achievement'));assert.ok(earned.parent.textContent.includes('+47'));
  assert.equal(walk(earned.actions).filter(c=>c.tagName==='button').length,0);
  const handoff=render({...v,phase:'HANDOFF',seat:'p2'},locale);assert.equal(handoff.parent.textContent,'');assert.equal(handoff.actions.children.length,0);
});
test('level4 pools, fullcaster slots and four Hit Dice pass existing display and action guards',()=>{
  const runtime=()=>({currentHp:18,maxHp:25,tempHp:0,death:{successes:0,failures:0,stable:false,dead:false},conditions:[],exhaustion:0,
    concentration:null,resources:[],slots:[],movementLeft:30,availableHitDice:[10,10,10,10],lastLongRest:null});
  const fighter=view('EARNED');fighter.runtime=runtime();fighter.runtime.resources=[{pool:'SECOND_WIND',left:2,maximum:3}];fighter.canSecondWind=true;
  validateCampaignView(fighter);assert.deepEqual(commandFor(fighter,'SECOND_WIND',{},null,operation).input,{});
  const invalidMaximum=structuredClone(fighter);invalidMaximum.runtime.resources[0].maximum=2;invalid(invalidMaximum);
  fighter.battle={next:'p1',reaction:false,ended:false,round:1,distance:5,canAct:false,canMove:true,hit:null,damage:null,dice:[],legal:['SECOND_WIND','END_TURN']};
  delete fighter.canSecondWind;validateCampaignView(fighter);assert.equal(commandFor(fighter,'BATTLE',{order:'SECOND_WIND'},null,operation).input.order,'SECOND_WIND');
  const paths={BARBARIAN:'BERSERKER',BARD:'LORE',CLERIC:'LIFE',DRUID:'LAND',MONK:'OPEN_HAND',PALADIN:'DEVOTION',RANGER:'HUNTER',ROGUE:'THIEF',SORCERER:'DRACONIC',WARLOCK:'FIEND',WIZARD:'EVOKER'};
  for(const [basis,subclass]of Object.entries(paths)){
    const v=view('EARNED');v.company.heroes[0].basis=basis;Object.assign(v.growth.third,{basis,subclass});v.runtime=runtime();
    if(['BARD','CLERIC','DRUID','SORCERER','WIZARD'].includes(basis))v.runtime.slots=[{circle:1,maximum:4,used:2,shortRestRecovery:0},{circle:2,maximum:3,used:1,shortRestRecovery:0}];
    if(['PALADIN','RANGER'].includes(basis)){v.sheet.fightingStyle='DEFENSE';v.runtime.slots=[{circle:1,maximum:3,used:1,shortRestRecovery:0}];}
    if(basis==='WARLOCK')v.runtime.slots=[{circle:2,maximum:2,used:1,shortRestRecovery:1}];
    if(basis==='MONK')v.runtime.resources=[{pool:'FOCUS',left:2,maximum:4}];
    if(basis==='BARD')v.runtime.resources=[{pool:'BARDIC_INSPIRATION',left:2,maximum:4}];
    if(basis==='BARBARIAN')v.runtime.resources=[{pool:'RAGE',left:2,maximum:3}];
    if(basis==='PALADIN'){
      v.runtime.resources=[{pool:'LAY_ON_HANDS',left:15,maximum:20}];
      v.layOnHands={left:15,maximum:20,inCombat:false,targets:[{id:'p1',name:'Own hero'}]};
      assert.equal(handsDecision(v,'LAY_ON_HANDS',{target:'p1',points:2,cleanse:false}),true);
    }
    validateCampaignView(v);if(basis==='MONK')assert.equal(focusStock(v,'available'),true);
  }
});

test('a shared award with no legal score pair keeps the rest of the table usable',()=>{
  const current=view();current.growth.fourth.options=[];
  validateCampaignView(current);
  const {parent,actions,t}=render(current,'RU');
  assert.ok(parent.textContent.includes(t('growthFourthEmpty')));
  assert.ok(!walk(actions).some(n=>n.attributes['data-action']?.startsWith('growth-fourth-')));
  assert.equal(growthDecision(current,'GROWTH',{decision:'ROLL',abilities:['CON','CON']}),false);
});
