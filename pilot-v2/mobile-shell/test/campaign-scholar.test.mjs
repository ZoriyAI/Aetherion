import test from 'node:test';
import assert from 'node:assert/strict';
import {CampaignClient,commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {growthDecision} from '../src/browser/campaign-growth.mjs';
import {words} from '../src/browser/campaign-words.mjs';
import {surgeView,context,walk,operation,gameId} from './campaign-surge-fixture.mjs';

function scholar() {
  const v=surgeView();v.battle=null;v.company.heroes[0].basis='WIZARD';
  v.runtime.resources=[];v.sheet.classSkills=['INVESTIGATION','INSIGHT'];v.sheet.background='SAGE';
  v.growth={level:2,mode:'EARNED',die:6,modifier:2,fixedGain:6,face:null,gain:6,evidence:'The bridge opened.',
    scholarOptions:['ARCANA','HISTORY','INVESTIGATION']};
  return v;
}
const node=(ctx,id)=>walk(ctx.nodes.get('campaign-sheet')).find(n=>n.id===id);
test('Scholar uses exactly one proficient academic skill and rejects invalid projections',()=>{
  const v=scholar();assert.equal(validateCampaignView(v),v);
  for(const skill of v.growth.scholarOptions) {
    const input={decision:'SCHOLAR',skill};assert.equal(growthDecision(v,'GROWTH',input),true);
    const cmd=commandFor(v,'GROWTH',input,null,operation,gameId);assert.deepEqual(validateRecovery(cmd),cmd);
  }
  for(const input of [{decision:'SCHOLAR'},{decision:'SCHOLAR',skill:'INSIGHT'},{decision:'SCHOLAR',skill:'RELIGION'},
    {decision:'SCHOLAR',skill:'ARCANA',extra:true},{decision:'SCHOLAR',skills:['ARCANA']}]) {
    assert.throws(()=>commandFor(v,'GROWTH',input,null,operation),/INVALID_COMMAND/);
  }
  for(const patch of [{scholarOptions:['ARCANA']},{scholarOptions:['ARCANA','HISTORY','HISTORY']},
    {scholarOptions:['ARCANA','HISTORY','INSIGHT']},{scholarChosen:'ARCANA'},
    {scholarOptions:undefined,scholarChosen:'RELIGION'},{scholarOptions:undefined,scholarChosen:['ARCANA']}]) {
    assert.throws(()=>validateCampaignView({...v,growth:{...v.growth,...patch}}),/INVALID_RESPONSE/);
  }
  const chosen=structuredClone(v);delete chosen.growth.scholarOptions;chosen.growth.scholarChosen='HISTORY';
  validateCampaignView(chosen);assert.equal(growthDecision(chosen,'GROWTH',{decision:'SCHOLAR',skill:'HISTORY'}),false);
  const wrong=structuredClone(v);wrong.company.heroes[0].basis='BARD';
  assert.throws(()=>validateCampaignView(wrong),/INVALID_RESPONSE/);
});
for(const locale of ['RU','EN']) test(locale+' Scholar selection and saved result are accessible and explicit',()=>{
  const v=scholar(),ctx=context(v,locale);ctx.draw();
  const form=node(ctx,'scholar-form'),radios=walk(form).filter(n=>n.tagName==='input'),submit=walk(form).find(n=>n.tagName==='button');
  assert.equal(radios.length,3);assert.ok(radios.every(n=>n.type==='radio'&&n.name==='scholarSkill'));
  assert.ok(form.textContent.includes(words[locale].growthScholarHelp));assert.equal(submit.disabled,true);
  radios[1].checked=true;radios[1].onchange();assert.equal(submit.disabled,false);
  form.onsubmit({preventDefault(){}});assert.deepEqual(ctx.sent,[{verb:'GROWTH',input:{decision:'SCHOLAR',skill:'HISTORY'}}]);
  const chosen=structuredClone(v);delete chosen.growth.scholarOptions;chosen.growth.scholarChosen='HISTORY';
  ctx.client.view=chosen;ctx.draw();assert.equal(node(ctx,'scholar-form'),undefined);
  assert.ok(node(ctx,'growth-result').textContent.includes(words[locale].HISTORY));
  ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};ctx.draw();assert.equal(node(ctx,'growth-result'),undefined);
});
test('Scholar restored request is fenced by current options and revision',()=>{
  const v=scholar(),pending=commandFor(v,'GROWTH',{decision:'SCHOLAR',skill:'ARCANA'},null,operation,gameId);
  const client=new CampaignClient();client.gameId=gameId;client.pending=pending;assert.equal(client.isPendingStale(v),false);
  const done=structuredClone(v);delete done.growth.scholarOptions;done.growth.scholarChosen='ARCANA';
  assert.equal(client.isPendingStale(done),true);
  assert.throws(()=>validateRecovery({...pending,input:{decision:'SCHOLAR',skill:'INSIGHT'}}),/INVALID_RECOVERY/);
});
