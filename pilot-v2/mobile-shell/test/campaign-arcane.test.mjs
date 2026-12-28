import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {arcaneDecision,arcaneFinishInput} from '../src/browser/campaign-arcane-contract.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {surgeView,context,walk,operation,gameId} from './campaign-surge-fixture.mjs';

function wizard() {
  const v=surgeView();v.battle=null;delete v.growth;v.company.heroes[0].basis='WIZARD';
  v.runtime.resources=[];
  v.runtime.slots=[{circle:1,used:2,maximum:3,shortRestRecovery:0},{circle:2,used:1,maximum:2,shortRestRecovery:0}];
  v.rest={canSpend:true,healed:0,face:null,arcane:{budget:3,slots:[{circle:1,used:2},{circle:2,used:1}]}};
  return v;
}
const node=(ctx,id)=>walk(ctx.nodes.get('campaign-sheet')).find(n=>n.id===id);
test('Arcane Recovery validates exact available slots, budget, and recovery receipt',()=>{
  const v=wizard();assert.equal(validateCampaignView(v),v);
  for(const input of [{},{recover:{'1':1}},{recover:{'1':1,'2':1}}]) {
    assert.equal(arcaneDecision(v,'REST_FINISH',input),true);
    const cmd=commandFor(v,'REST_FINISH',input,null,operation,gameId);
    assert.deepEqual(validateRecovery(cmd),cmd);
  }
  for(const input of [{recover:{}},{recover:{'1':0}},{recover:{'1':-1}},{recover:{'1':3}},
    {recover:{'2':2}},{recover:{'3':1}},{recover:{'01':1}},{recover:{'1':1.5}},
    {recover:{'1':1},extra:true},{recover:null}]) {
    assert.equal(arcaneDecision(v,'REST_FINISH',input),false);
    assert.throws(()=>commandFor(v,'REST_FINISH',input,null,operation),/INVALID_COMMAND/);
  }
  const limited=wizard();limited.rest.arcane.budget=2;
  assert.equal(arcaneDecision(limited,'REST_FINISH',{recover:{'1':1,'2':1}}),false);
  for(const arcane of [null,{budget:0,slots:[]},{budget:3,slots:[{circle:1,used:1}]},
    {budget:3,slots:[{circle:1,used:2},{circle:1,used:2}]},{budget:3,slots:[{circle:2,used:1}]}]) {
    const bad=wizard();bad.rest.arcane=arcane;
    assert.throws(()=>validateCampaignView(bad),/INVALID_RESPONSE/);
  }
  const wrong=wizard();wrong.company.heroes[0].basis='BARD';
  assert.throws(()=>validateCampaignView(wrong),/INVALID_RESPONSE/);
  const noOffer=wizard();delete noOffer.rest.arcane;
  assert.equal(arcaneDecision(noOffer,'REST_FINISH',{}),true);
  assert.equal(arcaneDecision(noOffer,'REST_FINISH',{recover:{'1':1}}),false);
  assert.equal(arcaneDecision({...noOffer,rest:null},'REST_FINISH',{}),false);
  assert.equal(arcaneFinishInput({recover:{}}),false);
});
for(const locale of ['RU','EN']) test(locale+' Arcane Recovery shows budget and confirms allocation or skips',()=>{
  const v=wizard(),ctx=context(v,locale);ctx.draw();
  const form=node(ctx,'arcane-form'),one=node(ctx,'arcane-circle-1'),two=node(ctx,'arcane-circle-2'),apply=node(ctx,'arcane-apply');
  assert.ok(form.textContent.includes(words[locale].arcaneRecovery));
  assert.equal(node(ctx,'arcane-cost').attributes.role,'status');
  assert.equal(apply.disabled,true);
  one.value='2';one.onchange();two.value='1';two.onchange();assert.equal(apply.disabled,true);
  one.value='1';one.onchange();assert.equal(apply.disabled,false);
  form.onsubmit({preventDefault(){}});assert.deepEqual(ctx.sent,[{verb:'REST_FINISH',input:{recover:{'1':1,'2':1}}}]);
  const skip=walk(ctx.nodes.get('campaign-actions')).find(n=>n.tagName==='button'&&n.textContent===words[locale].arcaneSkip);
  assert.ok(skip);skip.onclick();assert.deepEqual(ctx.sent.at(-1),{verb:'REST_FINISH',input:{}});
  ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};ctx.draw();
  assert.equal(node(ctx,'arcane-form'),undefined);assert.equal(ctx.state.arcane,null);
});
test('Arcane Recovery pending operation is stale once offer changes',()=>{
  const v=wizard(),pending=commandFor(v,'REST_FINISH',{recover:{'1':2}},null,operation,gameId);
  const client=new CampaignClient();client.gameId=gameId;client.pending=pending;
  assert.equal(client.isPendingStale(v),false);
  const changed=wizard();delete changed.rest.arcane;
  assert.equal(client.isPendingStale(changed),true);
  assert.throws(()=>validateRecovery({...pending,input:{recover:{}}}),/INVALID_RECOVERY/);
});
