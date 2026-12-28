import test from 'node:test';
import assert from 'node:assert/strict';
import {commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {missileOrder,missileSelection} from '../src/browser/campaign-missile-contract.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {surgeView,context,walk,operation,gameId} from './campaign-surge-fixture.mjs';

const ids=['p1','resident:opening'];
function allocations(circle,prefix=[],start=0) {
  if(prefix.length===circle+2) return ['MAGIC_MISSILE:' + circle + ':' + prefix.join(',')];
  return ids.flatMap((id,i)=>i<start?[]:allocations(circle,[...prefix,id],i));
}
function wizard() {
  const v=surgeView(true);delete v.growth;v.company.heroes[0].basis='WIZARD';v.runtime.resources=[];
  v.battle.legal=[...allocations(1),...allocations(2),'END_TURN'];
  return v;
}
const node=(ctx,id)=>walk(ctx.nodes.get('campaign-sheet')).find(n=>n.id===id);
test('Magic Missile has localized spell and action names',()=>{
  for(const locale of ['RU','EN']) {
    assert.ok(words[locale]['spell:magic-missile']);
    assert.equal(words[locale]['spell:magic-missile'],words[locale].MAGIC_MISSILE);
  }
});
test('Magic Missile validates complete canonical allocations and membership',()=>{
  const v=wizard();assert.equal(validateCampaignView(v),v);
  assert.deepEqual(missileOrder('MAGIC_MISSILE:1:p1,p1,resident:opening'),{circle:1,targets:['p1','p1','resident:opening']});
  assert.equal(missileSelection(v.battle.legal,1,['resident:opening','p1','p1']),'MAGIC_MISSILE:1:p1,p1,resident:opening');
  for(const order of ['MAGIC_MISSILE:0:p1,p1','MAGIC_MISSILE:1:p1,p1','MAGIC_MISSILE:1:resident:opening,p1,p1',
    'MAGIC_MISSILE:1:p1,p1,p5','MAGIC_MISSILE:2:p1,p1,p1','MAGIC_MISSILE:1:p1,p1,resident:third']) {
    const bad=wizard();bad.battle.legal=[order];
    assert.throws(()=>validateCampaignView(bad),/INVALID_RESPONSE/);
    assert.throws(()=>commandFor(v,'BATTLE',{order},null,operation),/INVALID_COMMAND/);
  }
  const order=missileSelection(v.battle.legal,2,['resident:opening','p1','p1','resident:opening']);
  const cmd=commandFor(v,'BATTLE',{order},null,operation,gameId);
  assert.deepEqual(validateRecovery(cmd),cmd);
  assert.equal(missileSelection(v.battle.legal,1,['p1','','p1']),null);
  const reaction=wizard();reaction.battle.reaction=true;
  assert.throws(()=>validateCampaignView(reaction),/INVALID_RESPONSE/);
});
for(const locale of ['RU','EN']) test(locale+' Magic Missile requires slot, every dart, and explicit confirmation',()=>{
  const v=wizard(),ctx=context(v,locale);ctx.draw();
  const form=node(ctx,'missile-form'),circle=node(ctx,'missile-circle'),submit=node(ctx,'missile-submit');
  assert.ok(form.textContent.includes(words[locale].missileHelp));
  assert.equal(submit.disabled,true);
  assert.equal(walk(ctx.nodes.get('campaign-actions')).filter(n=>n.attributes['data-spell']==='MAGIC_MISSILE').length,0);
  circle.value='2';circle.onchange();
  const darts=[1,2,3,4].map(i=>node(ctx,'missile-dart-'+i));assert.ok(darts.every(Boolean));
  darts.forEach((dart,i)=>{dart.value=i%2?'p1':'resident:opening';dart.onchange();});
  assert.equal(submit.disabled,false);assert.deepEqual(ctx.sent,[]);
  form.onsubmit({preventDefault(){}});
  assert.deepEqual(ctx.sent,[{verb:'BATTLE',input:{order:'MAGIC_MISSILE:2:p1,p1,resident:opening,resident:opening'}}]);
  circle.value='1';circle.onchange();assert.equal(node(ctx,'missile-dart-4'),undefined);
  assert.equal(node(ctx,'missile-submit').disabled,true);
  ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};ctx.draw();
  assert.equal(node(ctx,'missile-form'),undefined);assert.equal(ctx.state.missile,null);
});
