import test from 'node:test';
import assert from 'node:assert/strict';
import {focusStock} from '../src/browser/campaign-focus-contract.mjs';
import {mobilityDecision,validateMobilityView} from '../src/browser/campaign-mobility-contract.mjs';
import {martialDecision,validateMartialView} from '../src/browser/campaign-martial-contract.mjs';
import {commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {martialView} from './campaign-martial-fixture.mjs';
import {operation,gameId} from './campaign-surge-fixture.mjs';

function viewFor(level=2,left=level) {
  const view=martialView(false,level);
  view.runtime.resources=view.runtime.resources.filter(pool=>pool.pool!=='FOCUS');
  view.runtime.resources.push({pool:'FOCUS',left,maximum:level});
  Object.assign(view.battle,{movementLeft:40,legal:['FLURRY_STR_FIXED','PATIENT_DEFENSE_FOCUS','STEP_OF_WIND_FOCUS','END_TURN']});
  return view;
}
const paidOrders=['FLURRY_STR_FIXED','PATIENT_DEFENSE_FOCUS','STEP_OF_WIND_FOCUS'];
function paidAllowed(view,order) {
  return order.startsWith('FLURRY_') ? martialDecision(view,'BATTLE',{order}) : mobilityDecision(view,'BATTLE',{order});
}
function setFocus(view,pools) {
  view.runtime.resources=[...view.runtime.resources.filter(pool=>pool.pool!=='FOCUS'),...pools];
}

for(const level of [2,3]) test('shared Focus stock separates optional, available and spent at level '+level,()=>{
  for(const left of [0,1,level]) {
    const view=viewFor(level,left),before=structuredClone(view);
    assert.equal(focusStock(view),true);
    assert.equal(focusStock(view,'available'),left>0);
    assert.equal(focusStock(view,'spent'),left<level);
    for(const order of paidOrders) assert.equal(paidAllowed(view,order),left>0,order);
    const spent=structuredClone(view);spent.runtime.resources.find(pool=>pool.pool==='BONUS_ACTION').left=0;
    spent.battle.legal=['FOLLOW_STR_FIXED','END_TURN'];spent.battle.flurryRemaining=1;
    assert.equal(martialDecision(spent,'BATTLE',{order:'FOLLOW_STR_FIXED'}),left<level);
    if(left<level) assert.doesNotThrow(()=>validateMartialView(spent));
    else assert.throws(()=>validateMartialView(spent),/INVALID_RESPONSE/);
    delete spent.battle.flurryRemaining;spent.battle.legal=['END_TURN'];
    Object.assign(spent.battle,{disengaged:true,jumpDoubled:true});
    if(left<level) assert.doesNotThrow(()=>validateMobilityView(spent));
    else assert.throws(()=>validateMobilityView(spent),/INVALID_RESPONSE/);
    assert.deepEqual(view,before);
  }
});

const invalidPools=[
  ['extra key',pool=>[{...pool,hidden:true}]],
  ['duplicate',pool=>[pool,{...pool}]],
  ['null left',pool=>[{...pool,left:null}]],
  ['null maximum',pool=>[{...pool,maximum:null}]],
  ['missing left',pool=>[{pool:pool.pool,maximum:pool.maximum}]],
  ['missing maximum',pool=>[{pool:pool.pool,left:pool.left}]],
  ['negative',pool=>[{...pool,left:-1}]],
  ['overflow',pool=>[{...pool,left:pool.maximum+1}]],
  ['fraction left',pool=>[{...pool,left:0.5}]],
  ['string left',pool=>[{...pool,left:'1'}]],
  ['fraction maximum',pool=>[{...pool,maximum:2.5}]],
  ['wrong maximum',pool=>[{...pool,maximum:pool.maximum+1}]],
];
for(const [name,pools] of invalidPools) test('malformed Focus '+name+' cannot bypass either consumer',()=>{
  const view=viewFor();setFocus(view,pools({pool:'FOCUS',left:1,maximum:2}));
  for(const usage of ['optional','available','spent']) assert.equal(focusStock(view,usage),false,usage);
  for(const order of paidOrders) {
    assert.equal(paidAllowed(view,order),false,order);
    assert.throws(()=>commandFor(view,'BATTLE',{order},null,operation),/INVALID_COMMAND/);
  }
  assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
  assert.throws(()=>validateMobilityView(view),/INVALID_RESPONSE/);
  assert.throws(()=>validateMartialView(view),/INVALID_RESPONSE/);
});

test('Focus requires the exact Monk actor, sheet, play phase and safe level from two',()=>{
  for(const modify of [v=>{v.growth.level=1;},v=>{v.growth.level=2.5;},v=>{v.growth.level='2';},
    v=>{v.growth.level=Number.MAX_SAFE_INTEGER+1;},v=>{v.growth=null;},v=>{v.sheet=null;},
    v=>{v.company.heroes[0].basis='ROGUE';},v=>{v.phase='HANDOFF';}]) {
    const view=viewFor();modify(view);
    for(const usage of ['optional','available','spent']) assert.equal(focusStock(view,usage),false);
    for(const order of paidOrders) assert.equal(paidAllowed(view,order),false,order);
    assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
  }
});

test('legacy absent Focus keeps free movement and martial choices, never paid or spent rights',()=>{
  for(const level of [1,2,3]) {
    const view=viewFor(level);setFocus(view,[]);
    view.battle.legal=['BONUS_STR_FIXED',...(level>=2?['PATIENT_DEFENSE','STEP_OF_WIND']:[]),'END_TURN'];
    assert.equal(focusStock(view),true);assert.equal(focusStock(view,'available'),false);assert.equal(focusStock(view,'spent'),false);
    assert.equal(martialDecision(view,'BATTLE',{order:'BONUS_STR_FIXED'}),true);
    assert.doesNotThrow(()=>validateMartialView(view));assert.doesNotThrow(()=>validateMobilityView(view));
    for(const order of ['PATIENT_DEFENSE','STEP_OF_WIND']) assert.equal(mobilityDecision(view,'BATTLE',{order}),level>=2);
    for(const order of paidOrders) {view.battle.legal.push(order);assert.equal(paidAllowed(view,order),false);}
  }
});

test('valid paid commands retain exact recovery packet and reject added fields',()=>{
  const view=viewFor(),before=structuredClone(view);
  assert.equal(validateCampaignView(view),view);
  for(const order of paidOrders) {
    const cmd=commandFor(view,'BATTLE',{order},null,operation,gameId);
    assert.deepEqual(cmd.input,{order});assert.equal(validateRecovery(cmd),cmd);
    for(const patch of [{focus:1},{spent:true},{left:1},{order:null}]) {
      const input={order,...patch};
      assert.throws(()=>commandFor(view,'BATTLE',input,null,operation),/INVALID_COMMAND/);
      assert.throws(()=>validateRecovery({...cmd,input}),/INVALID_RECOVERY/);
    }
  }
  assert.deepEqual(view,before);
});

for (const resources of [{},[null],null]) {
  test(`invalid resources ${JSON.stringify(resources)} fail before class-specific stock access`,()=>{
    const view=viewFor();
    view.runtime.resources=resources;
    assert.throws(()=>validateCampaignView(view),{message:'INVALID_RESPONSE'});
  });
}
