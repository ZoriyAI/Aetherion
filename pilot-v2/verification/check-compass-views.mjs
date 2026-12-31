// Run after campaign-three-battle.py --compass or --crossing. Only read the isolated proof directory.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {validateCampaignView} from '../mobile-shell/src/browser/campaign-validation.mjs';
import {stepDecision,stepOrders} from '../mobile-shell/src/browser/campaign-step-contract.mjs';

const root=process.argv[2];
assert.ok(root,'Supply the directory from campaign-three-battle.py --compass or --crossing');
const load=async path=>JSON.parse(await readFile(join(root,path),'utf8'));
const proof=await load('proof.json');
assert.equal(proof.status,'PASS');
const crossing=proof.crossing;
assert.equal((crossing??proof.compass)?.status,'PASS');
const rows=await load('campaign/views.json');
let count=0,steps=0;
for(const [index,{verb,input,response:{view}}] of rows.entries()){
  if(view?.battle){validateCampaignView(view);count++;}
  if(verb!=='BATTLE'||!(crossing ? input?.order===crossing.route.order : stepOrders.includes(input?.order)))continue;
  const before=rows[index-1].response.view;

  assert.equal(view.revision,before.revision+1);
  assert.equal(stepDecision(before,verb,input),true);
  assert.equal(stepDecision(before,verb,{...input,cost:0}),false);
  if(crossing){
    assert.deepEqual(before.battle.crossOptions.find(o=>o.order===input.order),crossing.route);
    const resumed=rows[index+1],answer=rows[index+2];
    assert.equal(resumed.verb,'CONTINUE');
    assert.deepEqual(resumed.response.view.battle,view.battle);
    assert.equal(answer.verb,'NPC_STEP');
    assert.equal(view.battle.reaction,true);
    assert.equal(stepDecision(view,verb,input),false);
    assert.equal(answer.response.view.battle.reaction,false);
    assert.equal(view.runtime.movementLeft,before.runtime.movementLeft-5);
    assert.equal(answer.response.view.runtime.movementLeft,before.runtime.movementLeft-crossing.route.cost);
    steps++;
    continue;
  }
  assert.equal(before.seat,proof.compass.seat);
  assert.deepEqual(before.battle.stepOptions.find(o=>o.order===input.order),proof.compass.option);
  for(const [state,expected] of [[before,proof.compass.before],[view,proof.compass.after]]){
    const member=state.battle.members.find(m=>m.id===proof.compass.seat);
    assert.deepEqual([member.x,member.y],expected);
  }
  steps++;
}
assert.equal(steps,1);
console.log(JSON.stringify({battleViews:count,steps,validated:true}));
