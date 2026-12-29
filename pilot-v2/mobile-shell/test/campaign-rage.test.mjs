import test from 'node:test';
import assert from 'node:assert/strict';
import {commandFor,validateCampaignView,validateRecovery,CampaignClient} from '../src/browser/campaign-client.mjs';
import {surgeView,context,walk,buttons,operation,gameId} from './campaign-surge-fixture.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {classGuide} from '../src/browser/campaign-class-guide.mjs';
import {battleButtons} from '../src/browser/campaign-battle-buttons.mjs';

test('a long list of destinations cannot bury End Turn or reorder targets in the server record',()=>{
  const legal=Object.freeze(['RAGE','STRIKE:resident:second','RETREAT:p2','RETREAT:resident:second','END_TURN']);
  assert.deepEqual(battleButtons({legal,members:[{},{}]}),
    ['RAGE','STRIKE:resident:second','END_TURN','RETREAT:p2','RETREAT:resident:second']);
  assert.equal(battleButtons({legal}),legal);
  const reaction=['ACCEPT','DECLINE'];
  assert.equal(battleButtons({legal:reaction,members:[{},{}]}),reaction);
});
import {compareClass} from '../src/browser/campaign-class-comparison.mjs';
function fixture(grouped=false,active=false) {
  const view=surgeView(grouped);view.company.heroes[0].basis='BARBARIAN';
  Object.assign(view.growth,{die:12,fixedGain:9,gain:9});
  view.runtime.resources=[{pool:'RAGE',left:active?1:2,maximum:2},{pool:'BONUS_ACTION',left:1,maximum:1}];
  view.rage={left:active?1:2,maximum:2,active,damageBonus:2,throughNextTurn:active};
  Object.assign(view.battle,{canAct:true,legal:[active?'EXTEND_RAGE':'RAGE','END_TURN']});return view;
}
const node=(ctx,id)=>walk(ctx.nodes.get('campaign-sheet')).find(n=>n.id===id);
for(const grouped of [false,true]) for(const active of [false,true]) test('Rage exact command and recovery '+grouped+' '+active,()=>{
  const view=fixture(grouped,active),order=active?'EXTEND_RAGE':'RAGE';assert.equal(validateCampaignView(view),view);
  const command=commandFor(view,'BATTLE',{order},null,operation,gameId);assert.equal(validateRecovery(command),command);
  for(const input of [{order:order+':p1'},{order,active:true},{order,damageBonus:99}]) {
    assert.throws(()=>commandFor(view,'BATTLE',input,null,operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery({...command,input}),/INVALID_RECOVERY/);
  }
  view.battle.legal=['END_TURN'];assert.throws(()=>commandFor(view,'BATTLE',{order},null,operation),/INVALID_COMMAND/);
});
for(const locale of ['RU','EN']) for(const grouped of [false,true]) test(locale+' Rage costs effects and confirmed result '+grouped,()=>{
  const view=fixture(grouped),ctx=context(view,locale),t=words[locale],before=structuredClone(view);ctx.draw();
  const control=buttons(ctx.nodes.get('campaign-actions')).find(n=>n.textContent.startsWith(t.RAGE));assert.ok(control);
  assert.ok(node(ctx,'rage-stock').textContent.includes('2 / 2'));assert.ok(node(ctx,'rage-bonus-stock').textContent.includes('1 / 1'));
  assert.equal(node(ctx,'RAGE-cost').textContent,t.RAGECost);assert.equal(node(ctx,'RAGE-help').textContent,t.RAGEHelp);
  assert.equal(control.attributes['aria-describedby'],'RAGE-cost RAGE-help rage-stock rage-bonus-stock');
  assert.equal(node(ctx,'rage-result'),undefined);assert.deepEqual(ctx.sent,[]);assert.deepEqual(view,before);
  control.onclick();assert.deepEqual(ctx.sent,[{verb:'BATTLE',input:{order:'RAGE'}}]);
  view.rage={left:1,maximum:2,active:true,damageBonus:2,throughNextTurn:true,lastOrder:'RAGE'};
  view.runtime.resources[0].left=1;view.runtime.resources[1].left=0;view.battle.legal=['END_TURN'];ctx.draw();
  assert.equal(node(ctx,'rage-result').attributes.role,'status');assert.equal(node(ctx,'rage-result').textContent,t.rageStarted);
  assert.equal(node(ctx,'rage-duration').textContent,t.rageThroughNextTurn);assert.ok(node(ctx,'rage-stock').textContent.includes('1 / 2'));
  assert.ok(!buttons(ctx.nodes.get('campaign-actions')).some(n=>n.textContent.startsWith(t.RAGE)));
  view.rage.throughNextTurn=false;delete view.rage.lastOrder;ctx.draw();assert.equal(node(ctx,'rage-result'),undefined);
  assert.equal(node(ctx,'rage-duration').textContent,t.rageThroughCurrentTurn);
  view.rage.throughNextTurn=true;view.rage.lastOrder='EXTEND_RAGE';ctx.draw();assert.equal(node(ctx,'rage-result').textContent,t.rageExtended);
  delete view.rage.lastOrder;view.runtime.resources[1].left=1;view.battle.legal=['EXTEND_RAGE','END_TURN'];ctx.draw();
  const extend=buttons(ctx.nodes.get('campaign-actions')).find(n=>n.textContent.startsWith(t.EXTEND_RAGE));assert.ok(extend);
  assert.equal(node(ctx,'EXTEND_RAGE-cost').textContent,t.EXTEND_RAGECost);
  extend.onclick();assert.deepEqual(ctx.sent.at(-1),{verb:'BATTLE',input:{order:'EXTEND_RAGE'}});
  ctx.client.view={phase:'HANDOFF',revision:8,seat:'p1'};ctx.draw();
  for(const id of ['rage-stock','rage-result','rage-duration','RAGE-cost','EXTEND_RAGE-cost'])assert.equal(node(ctx,id),undefined);
});
for(const locale of ['RU','EN']) test(locale+' class preview introduces usable Rage and its limits before commitment',()=>{
  const guide=classGuide('BARBARIAN',locale),comparison=compareClass('BARBARIAN',locale);assert.ok(guide.terms.includes('RAGE'));
  assert.doesNotMatch(guide.play+' '+comparison.weak,/пока недоступна|not available yet/iu);
  assert.match(guide.play,locale==='RU'?/бонусн.*действ/iu:/Bonus Action/u);
  assert.match(comparison.weak,locale==='RU'?/тяжёл/iu:/Heavy Armor/u);
});

for(const grouped of [false,true]) test('rejects malformed and foreign personal Rage projections '+grouped,()=>{
  const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
  for(const patch of [{left:-1},{left:3},{maximum:0},{active:1},{damageBonus:0},{throughNextTurn:1},{left:'2'},
    {active:false,throughNextTurn:true},{private:'foreign'},{lastOrder:'STRIKE'},{lastOrder:'EXTEND_RAGE'}]) {
    const view=fixture(grouped);Object.assign(view.rage,patch);invalid(view);
  }
  for(const change of [v=>{v.company.heroes[0].basis='FIGHTER';},v=>{v.sheet=null;},
    v=>{v.runtime.resources[0].left=0;},v=>{v.runtime.resources.push({...v.runtime.resources[0]});},
    v=>{v.runtime.resources=v.runtime.resources.filter(pool=>pool.pool!=='RAGE');}]) {
    const view=fixture(grouped);change(view);invalid(view);
  }
  for(const change of [v=>{v.runtime.resources[1].left=0;},v=>{v.runtime.currentHp=0;},
    v=>{v.battle.reaction=true;},v=>{v.battle.next='npc';},v=>{v.runtime.conditions=['INCAPACITATED'];},
    v=>{v.pending={seat:'p1',kind:'FREE',words:'Wait'};},v=>{delete v.rage;},
    v=>{v.battle.legal=['RAGE','DEATH_SAVE'];}]) {
    const view=fixture(grouped);change(view);invalid(view);
    assert.throws(()=>commandFor(view,'BATTLE',{order:'RAGE'},null,operation),/INVALID_COMMAND/);
  }
  invalid({phase:'HANDOFF',revision:8,seat:'p2',rage:fixture().rage});
});
test('existing Rage cannot restart and extends with zero remaining uses',()=>{
  const view=fixture(false,true);view.battle.legal=['EXTEND_RAGE','END_TURN'];
  assert.throws(()=>commandFor(view,'BATTLE',{order:'RAGE'},null,operation),/INVALID_COMMAND/);
  assert.equal(commandFor(view,'BATTLE',{order:'EXTEND_RAGE'},null,operation).input.order,'EXTEND_RAGE');
  view.rage.left=view.runtime.resources[0].left=0;view.battle.legal=['EXTEND_RAGE','END_TURN'];
  assert.equal(validateCampaignView(view),view);
  assert.equal(commandFor(view,'BATTLE',{order:'EXTEND_RAGE'},null,operation).input.order,'EXTEND_RAGE');
  assert.throws(()=>commandFor(view,'BATTLE',{order:'RAGE'},null,operation),/INVALID_COMMAND/);
});
for(const locale of ['RU','EN']) test(locale+' world feature names and language redraw never issue commands',()=>{
  const view=fixture(false,true),name=locale==='RU'?'Стальной порыв':'Steel surge';
  view.company.worldTerms={locale,names:{RAGE:name}};
  const ctx=context(view,locale);ctx.draw();assert.ok(ctx.nodes.get('campaign-sheet').textContent.includes(name));
  assert.ok(buttons(ctx.nodes.get('campaign-actions')).some(n=>n.textContent.startsWith(words[locale].rageExtendPrefix+' '+name)));
  ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();assert.deepEqual(ctx.sent,[]);
  assert.ok(!ctx.nodes.get('campaign-sheet').textContent.includes(name));
});
for(const order of ['RAGE','EXTEND_RAGE']) for(const mode of ['same','withdrawn','committed']) test('Rage reload recovery '+order+' '+mode,async()=>{
  const view=fixture(false,order==='EXTEND_RAGE');
  const pending={operation,expected:view.revision,seat:'p1',verb:'BATTLE',input:{order},gameId};
  if(mode==='withdrawn')view.battle.legal=['END_TURN'];if(mode==='committed')view.revision++;
  const requests=[],client=new CampaignClient({storage:{getItem:()=>JSON.stringify(pending),setItem:()=>{}},
    fetcher:async(_url,options)=>{requests.push(JSON.parse(options.body));return {ok:true,status:200,json:async()=>({status:200,view,gameId})};}});
  assert.equal(await client.resume(),true);assert.deepEqual(requests,[{}]);assert.deepEqual(client.pending,mode==='same'?pending:null);
});

for(const locale of ['RU','EN']) test(locale+' personal feature alias remains independent from book names',()=>{
  const view=fixture(),name=locale==='RU'?'Воля защитника':'Guardian will';view.featureNames={RAGE:name};
  const ctx=context(view,locale);ctx.draw();assert.ok(buttons(ctx.nodes.get('campaign-actions')).some(n=>n.textContent.startsWith(name)));
  ctx.state.bookNames=true;ctx.draw();assert.ok(buttons(ctx.nodes.get('campaign-actions')).some(n=>n.textContent.startsWith(words[locale].RAGE)));
  assert.deepEqual(ctx.sent,[]);
});

for(const locale of ['RU','EN']) for(const planned of [false,true]) test(locale+' explicit Rage before a Strength check '+planned,()=>{
  const view=fixture();view.battle=null;view.canRage=true;
  if(planned) {
    view.pending={seat:'p1',kind:'FREE',words:'Lift the gate'};
    view.plan={ability:'STR',skill:'ATHLETICS',dc:12,onSuccess:'Open',onFailure:'Closed'};
  }
  assert.equal(validateCampaignView(view),view);const ctx=context(view,locale);ctx.draw();
  const button=node(ctx,'rage-quiet');assert.ok(button);assert.equal(node(ctx,'rage-quiet-help').textContent,words[locale].rageQuietHelp);
  assert.deepEqual(ctx.sent,[]);button.onclick();assert.deepEqual(ctx.sent,[{verb:'RAGE',input:{}}]);
  const cmd=commandFor(view,'RAGE',{},null,operation,gameId);assert.equal(validateRecovery(cmd),cmd);
  for(const input of [{active:true},{order:'RAGE'}]) {
    assert.throws(()=>commandFor(view,'RAGE',input,null,operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery({...cmd,input}),/INVALID_RECOVERY/);
  }
  delete view.canRage;view.rage.active=true;view.rage.throughNextTurn=true;view.rage.lastOrder='RAGE';view.rage.left=view.runtime.resources[0].left=1;
  assert.equal(validateCampaignView(view),view);ctx.draw();assert.equal(node(ctx,'rage-quiet'),undefined);
  assert.equal(node(ctx,'rage-result').textContent,words[locale].rageStarted);
  assert.equal(node(ctx,'rage-duration').textContent,words[locale].rageQuietThroughNextAction);
});
test('standalone Rage requires its explicit server offer and never runs during battle',()=>{
  for(const change of [v=>{v.canRage=false;},v=>{delete v.canRage;},v=>{v.rage.left=v.runtime.resources[0].left=0;},
    v=>{v.battle=fixture().battle;},v=>{v.plan={ability:'DEX'};v.pending={seat:'p1',kind:'FREE',words:'Hide'};}]) {
    const view=fixture();view.battle=null;view.canRage=true;change(view);
    assert.throws(()=>commandFor(view,'RAGE',{},null,operation),/INVALID_COMMAND/);
    if(Object.hasOwn(view,'canRage'))assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
  }
});
for(const locale of ['RU','EN']) for(const planned of [false,true]) test(locale+' extend Rage outside battle with zero uses '+planned,()=>{
  const view=fixture(false,true);view.battle=null;view.rage.left=view.runtime.resources[0].left=0;
  view.rage.throughNextTurn=false;view.canExtendRage=true;
  if(planned) {
    view.pending={seat:'p1',kind:'FREE',words:'Lift the gate'};
    view.plan={ability:'STR',skill:'ATHLETICS',dc:12,onSuccess:'Open',onFailure:'Closed'};
  }
  assert.equal(validateCampaignView(view),view);const ctx=context(view,locale);ctx.draw();
  const extend=node(ctx,'rage-extend-quiet');assert.ok(extend);assert.equal(node(ctx,'rage-quiet'),undefined);
  assert.deepEqual(ctx.sent,[]);extend.onclick();assert.deepEqual(ctx.sent,[{verb:'EXTEND_RAGE',input:{}}]);
  const cmd=commandFor(view,'EXTEND_RAGE',{},null,operation,gameId);assert.equal(validateRecovery(cmd),cmd);
  assert.throws(()=>commandFor(view,'RAGE',{},null,operation),/INVALID_COMMAND/);
  view.rage.throughNextTurn=true;view.rage.lastOrder='EXTEND_RAGE';delete view.canExtendRage;
  assert.equal(validateCampaignView(view),view);ctx.draw();assert.equal(node(ctx,'rage-result').textContent,words[locale].rageExtended);
  assert.equal(node(ctx,'rage-duration').textContent,words[locale].rageQuietThroughNextAction);
  ctx.client.view={phase:'HANDOFF',revision:8,seat:'p1'};ctx.draw();assert.equal(node(ctx,'rage-extend-quiet'),undefined);
});

for(const grouped of [false,true]) test('paid activation is rejected while Rage is active even if a forged legal list grants it '+grouped,()=>{
  const view=fixture(grouped,true);view.battle.legal=['RAGE','EXTEND_RAGE','END_TURN'];
  assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
  assert.throws(()=>commandFor(view,'BATTLE',{order:'RAGE'},null,operation),/INVALID_COMMAND/);
  view.battle=null;view.canRage=true;
  assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
  assert.throws(()=>commandFor(view,'RAGE',{},null,operation),/INVALID_COMMAND/);
});
test('quiet extension flags and exact input fail closed for stale or unrelated windows',()=>{
  for(const change of [v=>{v.canExtendRage=false;},v=>{delete v.canExtendRage;},v=>{v.rage.active=false;},
    v=>{v.rage.throughNextTurn=true;},v=>{v.battle=fixture(false,true).battle;},
    v=>{v.pending={seat:'p1',kind:'FREE',words:'Hide'};v.plan={ability:'DEX'};}]) {
    const view=fixture(false,true);view.battle=null;view.rage.throughNextTurn=false;view.canExtendRage=true;change(view);
    assert.throws(()=>commandFor(view,'EXTEND_RAGE',{},null,operation),/INVALID_COMMAND/);
    if(Object.hasOwn(view,'canExtendRage'))assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
  }
  const view=fixture(false,true);view.battle=null;view.rage.throughNextTurn=false;view.canExtendRage=true;
  const cmd=commandFor(view,'EXTEND_RAGE',{},null,operation,gameId);
  for(const input of [{order:'EXTEND_RAGE'},{use:0}]) {
    assert.throws(()=>commandFor(view,'EXTEND_RAGE',input,null,operation),/INVALID_COMMAND/);
    assert.throws(()=>validateRecovery({...cmd,input}),/INVALID_RECOVERY/);
  }
});
for(const locale of ['RU','EN']) test(locale+' compact Rage follows the principal battle facts without hiding costs',()=>{
  const view=fixture();view.battle.movementLeft=30;const ctx=context(view,locale);ctx.draw();
  const root=ctx.nodes.get('campaign-sheet'),all=walk(root),facts=all.find(n=>n.className==='battle-facts');assert.ok(facts);
  for(const text of [words[locale].round,words[locale].distance,words[locale].battleNext])assert.ok(facts.textContent.includes(text));
  assert.ok(all.indexOf(facts)<all.indexOf(node(ctx,'rage-facts')));
  const tray=buttons(ctx.nodes.get('campaign-actions'));
  assert.ok(tray.some(n=>n.textContent===words[locale].END_TURN));
  assert.ok(!tray.some(n=>n.textContent===words[locale].CONTINUE));
  assert.equal(buttons(root).filter(n=>n.textContent===words[locale].CONTINUE).length,1);
  assert.equal(node(ctx,'rage-stock').parent,node(ctx,'rage-bonus-stock').parent);
  assert.equal(node(ctx,'rage-stock').parent.className,'rage-stock-row');
  assert.equal(node(ctx,'RAGE-cost').textContent,words[locale].RAGECost);
  assert.ok(root.textContent.includes(words[locale].rageEffects));assert.ok(root.textContent.includes(words[locale].rageDamageHelp));
  assert.match(words[locale].rageDamageHelp,locale==='RU'?/Бросок атаки.*не меняются/u:/does not change your attack roll/u);
  assert.doesNotMatch(words[locale].RAGEHelp,/заново|restart/iu);
});
for(const mode of ['same','withdrawn','committed']) test('quiet extension recovery '+mode,async()=>{
  const view=fixture(false,true);view.battle=null;view.rage.throughNextTurn=false;view.canExtendRage=true;
  const pending=commandFor(view,'EXTEND_RAGE',{},null,operation,gameId);
  if(mode==='withdrawn')delete view.canExtendRage;if(mode==='committed')view.revision++;
  const requests=[],client=new CampaignClient({storage:{getItem:()=>JSON.stringify(pending),setItem:()=>{}},
    fetcher:async(_url,options)=>{requests.push(JSON.parse(options.body));return {ok:true,status:200,json:async()=>({status:200,view,gameId})};}});
  assert.equal(await client.resume(),true);assert.deepEqual(requests,[{}]);assert.deepEqual(client.pending,mode==='same'?pending:null);
});
