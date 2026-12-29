import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {growthDecision,growthRecord} from '../src/browser/campaign-growth.mjs';
import {attackCost} from '../src/browser/campaign-battle-buttons.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {fifthView,fifthSubclasses} from './fixtures/fifth-growth-view.mjs';
const operation='a'.repeat(32),gameId='b'.repeat(32);
const invalid=value=>assert.throws(()=>validateCampaignView(value),/INVALID_RESPONSE/);
test('fifth exact private projection preserves prior receipts and accepts old level4 without fifth',()=>{
  for(const mode of ['WAIT','REVIEW','LOCKED','CHOOSE','EARNED'])validateCampaignView(fifthView(mode));
  const old=fifthView();delete old.growth.fifth;validateCampaignView(old);old.growth.level=5;invalid(old);
  for(const level of [1,2,3,6]){const v=fifthView();v.growth.level=level;invalid(v);}
  for(const key of Object.keys(fifthView().growth.fifth)){const v=fifthView();delete v.growth.fifth[key];invalid(v);}
  for(const patch of [{mode:'BAD'},{proficiency:2},{proficiency:4},{proficiency:'3'},{evidence:null},{evidence:''},
    {fixedGain:0},{fixedGain:1.2},{rollGains:[1]},{rollGains:new Array(10)},{face:1},{gain:707},{xp:6500}]){
    const v=fifthView();Object.assign(v.growth.fifth,patch);invalid(v);
  }
  for(const patch of [{phase:'HANDOFF'},{pending:{}},{activity:{kind:'SHORT'}},{rest:{}},{sheet:null}])invalid({...fifthView(),...patch});
  const busy=fifthView('LOCKED');busy.activity={kind:'SHORT'};validateCampaignView(busy);
  const earned=fifthView('EARNED');earned.activity={kind:'SHORT'};validateCampaignView(earned);
});
test('fifth earned gain matches projected fixed gain or exact rolled face without recomputation',()=>{
  const v=fifthView('EARNED');
  for(const [index,gain]of v.growth.fifth.rollGains.entries()){
    Object.assign(v.growth.fifth,{face:index+1,gain});validateCampaignView(v);
    const wrong=structuredClone(v);wrong.growth.fifth.gain=707;invalid(wrong);
  }
  for(const patch of [{face:0},{face:11},{face:1.5},{gain:0},{mode:'CHOOSE'},{evidence:null}]){
    const v=fifthView('EARNED');Object.assign(v.growth.fifth,patch);invalid(v);
  }
});
test('fifth GROWTH accepts only decision and fences stale/recovery/owner/busy state',()=>{
  for(const decision of ['FIXED','ROLL']){
    const v=fifthView(),command=commandFor(v,'GROWTH',{decision},null,operation,gameId);
    assert.deepEqual(command.input,{decision});assert.deepEqual(validateRecovery(command),command);
    const client=new CampaignClient({storage:{getItem:()=>JSON.stringify(command)}});client.gameId=gameId;client.view=v;
    assert.equal(client.isPendingStale(v),false);
    for(const current of [fifthView('EARNED'),fifthView('WAIT'),{...v,pending:{}},{...v,revision:13},{...v,phase:'HANDOFF',seat:'p2'}])assert.equal(client.isPendingStale(current),true);
  }
  assert.equal(growthDecision(fifthView('REVIEW'),'GROWTH',{decision:'REVIEW'}),true);
  for(const mode of ['WAIT','LOCKED','EARNED'])assert.equal(growthDecision(fifthView(mode),'GROWTH',{decision:'ROLL'}),false);
  for(const extra of [{face:10},{gain:707},{proficiency:3},{subclass:'CHAMPION'},{abilities:['CON','CON']},{fightingStyle:'DEFENSE'}])
    assert.throws(()=>commandFor(fifthView(),'GROWTH',{decision:'ROLL',...extra},null,operation),/INVALID_COMMAND/);
  const legacy=fifthView();delete legacy.growth.fifth;assert.equal(growthDecision(legacy,'GROWTH',{decision:'ROLL'}),false);
});
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};}
  querySelector(selector){return walk(this).find(node=>node.id===selector.slice(1))??null;}
  append(node){this.children.push(node);}setAttribute(key,value){this.attributes[key]=value;}
  set textContent(value){this.text=String(value);this.children=[];}get textContent(){return(this.text??'')+this.children.map(n=>n.textContent).join(' ');}
}
const walk=n=>[n,...n.children.flatMap(walk)];
function render(view,locale){
  const parent=new Element('main'),actions=new Element('nav'),sent=[];
  const t=key=>{assert.ok(Object.hasOwn(words[locale],key),key);return words[locale][key];};
  const add=(p,tag,text='')=>{const n=new Element(tag);n.textContent=text;p.append(n);return n;};
  const button=(p,key,onclick)=>{const n=add(p,'button',t(key));n.onclick=onclick;return n;};
  const env={client:{view},actions,add,button,t,send:(verb,input)=>sent.push({verb,input})};
  growthRecord(parent,env);return{parent,actions,sent,t,env};
}
for(const locale of ['RU','EN'])for(const basis of Object.keys(fifthSubclasses))test(locale+' '+basis+' renders fifth benefits, projected HP and proficiency without implicit command',()=>{
  const v=fifthView('CHOOSE',basis),{parent,actions,sent,t,env}=render(v,locale);
  assert.ok(parent.textContent.includes(t('growthFifth'+basis)));assert.ok(parent.textContent.includes(t('growthFifthProficiency')+': +3'));
  assert.ok(parent.textContent.includes('+707'));assert.ok(parent.textContent.includes('+1031'));
  for(const evidence of ['First achievement','Second achievement','Third achievement','Fourth achievement'])assert.ok(parent.textContent.includes(evidence));
  const controls=walk(actions).filter(n=>n.attributes['data-action']?.startsWith('growth-fifth-'));assert.equal(controls.length,2);assert.deepEqual(sent,[]);
  controls[1].onclick();assert.deepEqual(sent,[{verb:'GROWTH',input:{decision:'ROLL'}}]);
  env.client.view=fifthView('EARNED',basis);controls[0].onclick();assert.equal(sent.length,1);
  const earned=render(fifthView('EARNED',basis),locale);assert.equal(walk(earned.actions).filter(n=>n.tagName==='button').length,0);
  const handoff=render({phase:'HANDOFF',revision:13,seat:'p2'},locale);assert.equal(handoff.parent.textContent,'');assert.equal(handoff.actions.children.length,0);
});
test('L5 resources, spell slots, hit dice and explicit legal attack continuation use existing wire shapes',()=>{
  for(const basis of Object.keys(fifthSubclasses)){
    const v=fifthView('EARNED',basis);
    if(['BARD','CLERIC','DRUID','SORCERER','WIZARD'].includes(basis))v.runtime.slots=[{circle:1,maximum:4},{circle:2,maximum:3},{circle:3,maximum:2}];
    if(['PALADIN','RANGER'].includes(basis))v.runtime.slots=[{circle:1,maximum:4},{circle:2,maximum:2}];
    if(basis==='WARLOCK')v.runtime.slots=[{circle:3,maximum:2}];
    v.runtime.slots=v.runtime.slots.map(row=>({...row,used:1,shortRestRecovery:basis==='WARLOCK'?2:0}));
    const pools={FIGHTER:['SECOND_WIND',3],PALADIN:['LAY_ON_HANDS',25],MONK:['FOCUS',5],BARBARIAN:['RAGE',3],BARD:['BARDIC_INSPIRATION',4]};
    if(pools[basis])v.runtime.resources=[{pool:pools[basis][0],maximum:pools[basis][1],left:1}];
    validateCampaignView(v);
    if(['BARBARIAN','FIGHTER','MONK','PALADIN','RANGER'].includes(basis)){
      v.battle={next:'p1',reaction:false,ended:false,round:1,distance:5,canAct:false,canMove:true,hit:null,damage:null,dice:[],legal:['STRIKE','END_TURN']};
      validateCampaignView(v);assert.deepEqual(commandFor(v,'BATTLE',{order:'STRIKE'},null,operation).input,{order:'STRIKE'});
      const {parent,t,env}=render(v,'EN');attackCost(parent,v.battle,env);assert.ok(parent.textContent.includes(t('battleAttackContinuation')));
      v.battle.legal=['END_TURN'];assert.throws(()=>commandFor(v,'BATTLE',{order:'STRIKE'},null,operation),/INVALID_COMMAND/);
    }
  }
});

test('Font of Inspiration offers exact explicit slot spending and stale recovery fencing',()=>{
  const v=fifthView('EARNED','BARD');v.runtime.resources=[{pool:'BARDIC_INSPIRATION',left:0,maximum:3}];
  v.runtime.slots=[{circle:1,maximum:4,used:1,shortRestRecovery:0},{circle:3,maximum:2,used:0,shortRestRecovery:0}];
  v.canFontOfInspiration=[1,3];validateCampaignView(v);
  const command=commandFor(v,'FONT_OF_INSPIRATION',{circle:3},null,operation,gameId);assert.deepEqual(validateRecovery(command),command);
  for(const input of [{circle:2},{circle:4},{circle:'1'},{circle:1,amount:1},{circle:0}])assert.throws(()=>commandFor(v,'FONT_OF_INSPIRATION',input,null,operation),/INVALID_COMMAND/);
  const client=new CampaignClient({storage:{getItem:()=>JSON.stringify(command)}});client.gameId=gameId;client.view=v;
  assert.equal(client.isPendingStale(v),false);
  for(const patch of [{phase:'HANDOFF',seat:'p2'},{pending:{}},{activity:{kind:'SHORT'}},{rest:{}},{canFontOfInspiration:[1]}])assert.equal(client.isPendingStale({...v,...patch}),true);
  for(const offer of [[],[1,1],[2],[0],['1'],[4]])invalid({...v,canFontOfInspiration:offer});
  for(const patch of [{phase:'HANDOFF'},{activity:{kind:'SHORT'}},{rest:{}},{battle:{next:'p1',reaction:false,ended:false,round:1,distance:5,canAct:true,canMove:true,hit:null,damage:null,dice:[],legal:['END_TURN']}}])invalid({...v,...patch});
  const full=structuredClone(v);full.runtime.resources[0].left=3;invalid(full);
});
import {fontControls} from '../src/browser/campaign-font.mjs';
import {healingOrder,healingControls} from '../src/browser/campaign-healing.mjs';
for(const locale of ['RU','EN'])test(locale+' Font controls spend nothing while reading and send only chosen circle',()=>{
  const v=fifthView('EARNED','BARD');v.runtime.resources=[{pool:'BARDIC_INSPIRATION',left:0,maximum:3}];
  v.runtime.slots=[{circle:1,maximum:4,used:1,shortRestRecovery:0}];v.canFontOfInspiration=[1];
  const {parent,sent,env}=render(v,locale);fontControls(parent,env);assert.deepEqual(sent,[]);
  const control=walk(parent).find(n=>n.attributes['data-font-circle']==='1');assert.ok(control);control.onclick();
  assert.deepEqual(sent,[{verb:'FONT_OF_INSPIRATION',input:{circle:1}}]);
  env.client.view={phase:'HANDOFF',seat:'p2'};control.onclick();assert.equal(sent.length,1);
});
function spellBattle() {
  const v=fifthView('EARNED','CLERIC');
  v.battle={next:'p1',acting:'p1',reaction:false,ended:false,round:1,distance:5,canAct:true,canMove:true,hit:null,damage:null,dice:[],
    legal:['CURE:p1','CURE:2:p1','CURE:3:p2','HEALING_WORD:p1','HEALING_WORD:3:p2','END_TURN'],members:[{id:'p1',name:'Own hero',x:0,y:0,down:false},{id:'p2',name:'Other hero',x:5,y:0,down:false}]};
  return v;
}
test('explicit healing upcast and Eldritch continuation retain exact server legal identity',()=>{
  const v=spellBattle();validateCampaignView(v);
  for(const order of v.battle.legal)assert.deepEqual(commandFor(v,'BATTLE',{order},null,operation).input,{order});
  for(const order of ['CURE:1:p1','CURE:0:p1','CURE:10:p1','CURE:2:p2','HEALING_WORD:3:p3'])assert.throws(()=>commandFor(v,'BATTLE',{order},null,operation),/INVALID_COMMAND/);
  assert.deepEqual(healingOrder('CURE:3:p2'),{action:'CURE',circle:3,target:'p2'});
  v.growth.third.basis='WARLOCK';v.growth.third.subclass='FIEND';v.company.heroes[0].basis='WARLOCK';
  v.battle.spellBeamsRemaining=1;v.battle.legal=['ELDRITCH_BLAST:p2','END_ELDRITCH_BLAST'];v.battle.canAct=false;validateCampaignView(v);
  assert.equal(commandFor(v,'BATTLE',{order:'END_ELDRITCH_BLAST'},null,operation).input.order,'END_ELDRITCH_BLAST');
});
for(const locale of ['RU','EN'])test(locale+' healing chooses slot and target explicitly with no automatic cast',()=>{
  const v=spellBattle(),{parent,sent,env}=render(v,locale);env.state={};
  Element.prototype.replaceChildren=function(){this.children=[];};Element.prototype.reportValidity=()=>true;
  const controlled=healingControls(parent,env);assert.deepEqual(controlled,['CURE','HEALING_WORD']);assert.deepEqual(sent,[]);
  const form=walk(parent).find(n=>n.id==='healing-CURE'),selects=walk(form).filter(n=>n.tagName==='select'),submit=walk(form).find(n=>n.tagName==='button');
  assert.equal(submit.disabled,true);selects[0].value='3';selects[0].onchange();assert.equal(submit.disabled,true);
  selects[1].value='p2';selects[1].onchange();assert.equal(submit.disabled,false);assert.deepEqual(sent,[]);
  form.onsubmit({preventDefault(){}});assert.deepEqual(sent,[{verb:'BATTLE',input:{order:'CURE:3:p2'}}]);
  env.client.view={phase:'HANDOFF',seat:'p2'};form.onsubmit({preventDefault(){}});assert.equal(sent.length,1);
});

test('fifth beam continuation marker rejects illegal state, missing stop and invalid counts',()=>{
  const v=spellBattle();v.battle.legal=['ELDRITCH_BLAST:p2','END_ELDRITCH_BLAST'];v.battle.canAct=false;v.battle.spellBeamsRemaining=1;validateCampaignView(v);
  for(const patch of [{spellBeamsRemaining:0},{spellBeamsRemaining:2},{spellBeamsRemaining:1.5},{spellBeamsRemaining:'1'},{reaction:true},{next:'p2'},{legal:['ELDRITCH_BLAST:p2']}]){
    const changed=structuredClone(v);Object.assign(changed.battle,patch);invalid(changed);
  }
  const missing=structuredClone(v);delete missing.battle.spellBeamsRemaining;invalid(missing);
});
test('known level5 Bard keeps old d6 and new d8 grants without granting later dice',()=>{
  const v=fifthView('EARNED','BARD');v.minute=0;v.bardicGrant={target:'p2',sides:6,expiresAt:600};validateCampaignView(v);
  v.bardicGrant.sides=8;validateCampaignView(v);
  for(const sides of [10,12])invalid({...v,bardicGrant:{...v.bardicGrant,sides}});
  const held=fifthView('EARNED');held.minute=0;held.bardicDie={sides:6,expiresAt:600};validateCampaignView(held);
  held.bardicDie.sides=8;validateCampaignView(held);
  for(const sides of [10,12])invalid({...held,bardicDie:{...held.bardicDie,sides}});
});
import {rebukeOffer} from '../src/browser/campaign-check-display.mjs';
for(const locale of ['RU','EN'])test(locale+' Warlock circle3 reaction states actual slot and 4d10 damage',()=>{
  const v=fifthView('EARNED','WARLOCK');v.runtime.slots=[{circle:3,maximum:2,used:1,shortRestRecovery:2}];
  v.battle={next:'p1',reaction:true,ended:false,round:1,distance:5,canAct:false,canMove:false,hit:null,damage:null,dice:[],legal:['HELLISH_REBUKE','DECLINE_REBUKE'],rebuke:{attacker:'npc',damage:5,dc:14}};
  validateCampaignView(v);const {parent,env,t}=render(v,locale);rebukeOffer(parent,env);
  assert.ok(parent.textContent.includes(t('rebukeEffectThird')));assert.ok(parent.textContent.includes(t('circle')+': 3'));
});


test('remaining beam can be explicitly discarded when first beam dropped the last target; suspension drops marker',()=>{
  const v=spellBattle();v.battle.legal=['END_ELDRITCH_BLAST'];v.battle.canAct=false;v.battle.spellBeamsRemaining=1;
  validateCampaignView(v);assert.equal(commandFor(v,'BATTLE',{order:'END_ELDRITCH_BLAST'},null,operation).input.order,'END_ELDRITCH_BLAST');
  assert.throws(()=>commandFor(v,'BATTLE',{order:'ELDRITCH_BLAST:p2'},null,operation),/INVALID_COMMAND/);
  for(const extra of ['END_TURN','STRIKE','DODGE','HEALING_WORD:p1','CONCENTRATION_SAVE']){
    const mixed=structuredClone(v);mixed.battle.legal.push(extra);invalid(mixed);
  }
  const concentration=structuredClone(v);delete concentration.battle.spellBeamsRemaining;
  concentration.battle.legal=['CONCENTRATION_SAVE'];validateCampaignView(concentration);
  assert.throws(()=>commandFor(concentration,'BATTLE',{order:'END_ELDRITCH_BLAST'},null,operation),/INVALID_COMMAND/);
  const reaction=structuredClone(v);delete reaction.battle.spellBeamsRemaining;reaction.battle.reaction=true;
  reaction.battle.legal=['ACCEPT','DECLINE'];validateCampaignView(reaction);
  assert.throws(()=>commandFor(reaction,'BATTLE',{order:'END_ELDRITCH_BLAST'},null,operation),/INVALID_COMMAND/);
  validateCampaignView(v);
});
import {fontBattleAction,fontBattleOrder} from '../src/browser/campaign-font.mjs';
function fontBattleView() {
  const v=fifthView('EARNED','BARD');v.runtime.resources=[{pool:'BARDIC_INSPIRATION',left:0,maximum:3},{pool:'ACTION',left:0,maximum:1},{pool:'BONUS_ACTION',left:0,maximum:1},{pool:'REACTION',left:0,maximum:1}];
  v.runtime.slots=[{circle:1,maximum:4,used:1,shortRestRecovery:0},{circle:3,maximum:2,used:0,shortRestRecovery:0}];
  v.battle={next:'p1',reaction:false,ended:false,round:1,distance:5,canAct:false,canMove:true,hit:null,damage:null,dice:[],legal:['FONT_OF_INSPIRATION:1','FONT_OF_INSPIRATION:3','END_TURN']};
  return v;
}
test('battle Font has a distinct exact legal identity and no action-stock requirement',()=>{
  const v=fontBattleView();validateCampaignView(v);
  for(const circle of [1,3]){
    const order='FONT_OF_INSPIRATION:'+circle,command=commandFor(v,'BATTLE',{order},null,operation,gameId);
    assert.deepEqual(command.input,{order});assert.deepEqual(validateRecovery(command),command);
    const client=new CampaignClient({storage:{getItem:()=>JSON.stringify(command)}});client.gameId=gameId;client.view=v;
    assert.equal(client.isPendingStale(v),false);
    for(const current of [{...v,revision:13},{...v,phase:'HANDOFF',seat:'p2'},{...v,battle:{...v.battle,legal:['END_TURN']}}])assert.equal(client.isPendingStale(current),true);
  }
  for(const order of ['FONT_OF_INSPIRATION:0','FONT_OF_INSPIRATION:4','FONT_OF_INSPIRATION:03','FONT_OF_INSPIRATION:3:p1','FONT_OF_INSPIRATION','FONT_OF_INSPIRATION:2']){
    assert.throws(()=>commandFor(v,'BATTLE',{order},null,operation),/INVALID_COMMAND/);
  }
  for(const input of [{order:3},{order:null},{order:'FONT_OF_INSPIRATION:3',circle:3}])assert.throws(()=>commandFor(v,'BATTLE',input,null,operation),/INVALID_COMMAND/);
  for(const patch of [{next:'p2'},{reaction:true},{ended:true,outcome:'VICTORY'},{legal:['FONT_OF_INSPIRATION:3','CONCENTRATION_SAVE']}])invalid({...v,battle:{...v.battle,...patch}});
  for(const condition of ['INCAPACITATED','PARALYZED','PETRIFIED','STUNNED','UNCONSCIOUS']){
    const blocked=structuredClone(v);blocked.runtime.conditions=[condition];invalid(blocked);
  }
  const full=structuredClone(v);full.runtime.resources[0].left=3;invalid(full);
  const exhausted=structuredClone(v);exhausted.runtime.slots[1].used=2;invalid(exhausted);
  const wrongClass=structuredClone(v);wrongClass.company.heroes[0].basis='FIGHTER';invalid(wrongClass);
  assert.equal(fontBattleOrder('FONT_OF_INSPIRATION:3'),3);assert.equal(fontBattleOrder('CURE:3:p1'),null);
});
for(const locale of ['RU','EN'])test(locale+' battle Font names a specific slot circle and never treats it as a target',()=>{
  const v=fontBattleView(),{parent,actions,sent,env,t}=render(v,locale);
  for(const order of v.battle.legal)fontBattleAction(parent,order,env);
  const controls=walk(actions).filter(n=>n.attributes['data-font-circle']);assert.equal(controls.length,2);assert.deepEqual(sent,[]);
  assert.ok(controls[1].textContent.includes(t('circle')+': 3'));assert.ok(controls[1].textContent.includes(t('fontBattleSpend')));
  assert.equal(walk(parent).filter(node=>node.id==='font-battle-help').length,1);controls[1].onclick();
  assert.deepEqual(sent,[{verb:'BATTLE',input:{order:'FONT_OF_INSPIRATION:3'}}]);
  env.client.view={phase:'HANDOFF',seat:'p2'};controls[0].onclick();assert.equal(sent.length,1);
});
import {battleGrowthRecord} from '../src/browser/campaign-growth-history.mjs';
for(const locale of ['RU','EN'])test(locale+' combat collapses earned receipts and preserves locked access without growth actions',()=>{
  const v=fifthView('EARNED'),{parent,actions,sent,env,t}=render(v,locale);parent.children=[];actions.children=[];
  battleGrowthRecord(parent,env);
  const history=parent.querySelector('#growth-history');assert.ok(history);assert.equal(history.open,false);
  assert.ok(history.children[0].textContent.includes(t('growthLevel')+': 5'));
  assert.deepEqual(walk(history).filter(n=>n.attributes['data-earned-level']).map(n=>n.attributes['data-earned-level']),['2','3','4','5']);
  assert.equal(actions.children.length,0);assert.deepEqual(sent,[]);
  assert.ok(history.textContent.includes('First achievement'));assert.ok(history.textContent.includes('+707'));
  const locked=fifthView('LOCKED');env.client.view=locked;parent.children=[];battleGrowthRecord(parent,env);
  assert.deepEqual(walk(parent).filter(n=>n.attributes['data-earned-level']).map(n=>n.attributes['data-earned-level']),['2','3','4']);
  assert.ok(parent.children.some(n=>n.attributes.role==='status'&&n.textContent===t('growthFifthLOCKED')));
  env.client.view={phase:'HANDOFF',seat:'p2'};parent.children=[];battleGrowthRecord(parent,env);assert.equal(parent.children.length,0);
  env.client.view={...v,sheet:null};battleGrowthRecord(parent,env);assert.equal(parent.children.length,0);
});
