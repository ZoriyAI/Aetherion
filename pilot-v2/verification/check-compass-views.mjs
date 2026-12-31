// Run after campaign-three-battle.py --compass. Only read the isolated proof directory.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {validateCampaignView} from '../mobile-shell/src/browser/campaign-validation.mjs';
import {stepDecision,stepOrders} from '../mobile-shell/src/browser/campaign-step-contract.mjs';

const root=process.argv[2];
assert.ok(root,'Supply the directory from campaign-three-battle.py --compass');
const load=async path=>JSON.parse(await readFile(join(root,path),'utf8'));
const proof=await load('proof.json');
assert.equal(proof.status,'PASS');
assert.equal(proof.compass?.status,'PASS');
const rows=await load('campaign/views.json');
let count=0,steps=0;
for(const [index,{verb,input,response:{view}}] of rows.entries()){
  if(view?.battle){validateCampaignView(view);count++;}
  if(verb!=='BATTLE'||!stepOrders.includes(input?.order))continue;
  const before=rows[index-1].response.view;
  assert.equal(before.seat,proof.compass.seat);
  assert.equal(view.revision,before.revision+1);
  assert.equal(stepDecision(before,verb,input),true);
  assert.equal(stepDecision(before,verb,{...input,cost:0}),false);
  assert.deepEqual(before.battle.stepOptions.find(o=>o.order===input.order),proof.compass.option);
  for(const [state,expected] of [[before,proof.compass.before],[view,proof.compass.after]]){
    const member=state.battle.members.find(m=>m.id===proof.compass.seat);
    assert.deepEqual([member.x,member.y],expected);
  }
  steps++;
}
assert.equal(steps,1);
console.log(JSON.stringify({battleViews:count,steps,validated:true}));
