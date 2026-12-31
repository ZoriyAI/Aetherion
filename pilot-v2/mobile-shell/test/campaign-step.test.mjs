import test from 'node:test';
import assert from 'node:assert/strict';
import {commandFor,validateCampaignView,validateRecovery} from '../src/browser/campaign-client.mjs';
import {stepOrders} from '../src/browser/campaign-step-contract.mjs';
import {context,walk,buttons,operation,gameId} from './campaign-surge-fixture.mjs';
import {stepView} from './campaign-step-fixture.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const invalid=view=>assert.throws(()=>validateCampaignView(view),/INVALID_RESPONSE/);
const node=(ctx,id)=>walk(ctx.nodes.get('campaign-sheet')).find(node=>node.id===id);
for(const grouped of [false,true]) {
  test('grid steps exact commands and recovery '+grouped,()=>{
    const view=stepView(grouped);assert.equal(validateCampaignView(view),view);
    for(const order of stepOrders) {
      const cmd=commandFor(view,'BATTLE',{order},null,operation,gameId);assert.equal(validateRecovery(cmd),cmd);
      for(const input of [{order,cost:0},{order,target:'npc'},{order,reactors:[]},{order,x:5,y:0}]) {
        assert.throws(()=>commandFor(view,'BATTLE',input,null,operation),/INVALID_COMMAND/);
        assert.throws(()=>validateRecovery({...cmd,input}),/INVALID_RECOVERY/);
      }
    }
    for(const order of ['STEP','STEP_N:npc','STEP_NORTH','STEP_N:resident:opening','STEP_n','STEP_OF_WIND:STEP_N']) {
      const bad=structuredClone(view);bad.battle.legal.push(order);invalid(bad);
      assert.throws(()=>commandFor(view,'BATTLE',{order},null,operation),/INVALID_COMMAND/);
    }
  });
  test('step projections reject incomplete, extra, malformed and unauthorized data '+grouped,()=>{
    for(const mutate of [
      v=>delete v.battle.stepOptions,v=>v.battle.stepOptions=[],v=>v.battle.stepOptions=null,
      v=>v.battle.stepOptions.pop(),v=>v.battle.stepOptions.push(v.battle.stepOptions[0]),
      v=>v.battle.stepOptions[0].order='STEP_OF_WIND',v=>v.battle.stepOptions[0].cost=0,
      v=>v.battle.stepOptions[0].cost=7,v=>v.battle.stepOptions[0].cost='5',
      v=>v.battle.stepOptions[0].reactors=['secret'],v=>v.battle.stepOptions[0].reactors=['p1'],
      v=>v.battle.stepOptions[0].reactors=null,v=>v.battle.stepOptions[0].reactors=['npc','npc'],
      v=>v.battle.stepOptions[0].target='npc',v=>v.battle.stepOptions[0].reactors=[grouped?'npc':'resident:opening'],
      v=>v.battle.next='npc',v=>v.battle.ended=true,v=>v.battle.reaction=true,v=>v.battle.canMove=false,
      v=>v.battle.movementLeft=0,v=>v.battle.legal.push('DEATH_SAVE'),v=>v.runtime.currentHp=0,
      v=>v.pending={seat:'p1',kind:'FREE',words:'Wait'},v=>v.battle.legal=stepOrders,
      v=>v.battle.legal.push('STEP_N'),v=>v.battle.legal=['END_TURN']]) {
      const view=stepView(grouped);mutate(view);invalid(view);
      assert.throws(()=>commandFor(view,'BATTLE',{order:'STEP_N'},null,operation),/INVALID_COMMAND/);
    }
    if(grouped)for(const mutate of [v=>v.battle.acting='resident:opening',v=>v.battle.members[0].down=true,
      v=>{v.battle.members[1].down=true;v.battle.stepOptions[0].reactors=['resident:opening'];},v=>v.battle.duelOffset={x:5,y:0}]) {
      const view=stepView(true);mutate(view);invalid(view);
    }
    else for(const value of [undefined,null,{},[],{x:5,y:0,extra:true},{x:1,y:0},{x:0,y:'5'},{x:Infinity,y:0}]) {
      const view=stepView();view.battle.duelOffset=value;invalid(view);
    }
    const legacy=stepView(grouped);legacy.battle.legal=['APPROACH'+(grouped?':resident:opening':''),'END_TURN'];
    delete legacy.battle.stepOptions;delete legacy.battle.duelOffset;assert.equal(validateCampaignView(legacy),legacy);
    const crawl=stepView(grouped);crawl.battle.stepOptions.forEach(option=>option.cost=10);assert.equal(validateCampaignView(crawl),crawl);
  });
}
for(const locale of ['RU','EN'])for(const grouped of [false,true])test('native compass previews and commits without redraw '+locale+' '+grouped,()=>{
  const view=stepView(grouped,locale),ctx=context(view,locale),before=structuredClone(view),t=words[locale];ctx.draw();
  const panel=node(ctx,'step-compass');assert.equal(panel.tagName,'details');assert.equal(panel.open,false);
  assert.equal(node(ctx,'step-confirm').disabled,true);node(ctx,'step-confirm').onclick();assert.deepEqual(ctx.sent,[]);
  const radios=walk(panel).filter(node=>node.type==='radio');assert.equal(radios.length,8);
  assert.equal(radios.every(node=>node.attributes['aria-label'] && node.name==='step-direction'),true);
  const west=radios.find(node=>node.value==='STEP_W');west.checked=true;west.onchange();
  assert.deepEqual(ctx.sent,[]);assert.equal(node(ctx,'step-compass'),panel);
  assert.ok(node(ctx,'step-preview').textContent.includes(t.stepCost+': 5 '+t.stepFeet));
  assert.ok(node(ctx,'step-preview').textContent.includes(t.stepReactors));
  assert.ok(node(ctx,'step-preview').textContent.includes(view.battle.person));
  assert.ok(!node(ctx,'step-preview').textContent.includes(grouped?'resident:':'npc'));
  assert.ok(panel.textContent.includes(t.STEP_NE));
  node(ctx,'step-confirm').onclick();assert.deepEqual(ctx.sent.pop(),{verb:'BATTLE',input:{order:'STEP_W'}});
  const north=radios.find(node=>node.value==='STEP_N');north.checked=true;north.onchange();
  assert.ok(node(ctx,'step-preview').textContent.includes(t.stepSafe));assert.deepEqual(ctx.sent,[]);
  assert.deepEqual(view,before);
  for(const action of ['APPROACH','RETREAT'])assert.ok(buttons(ctx.nodes.get('campaign-actions')).some(n=>n.textContent.startsWith(t[action])));
});
for(const mode of ['revision','game','pending','fault','busy','handoff','withdrawn','redraw'])test('stale compass does not dispatch '+mode,()=>{
  const ctx=context(stepView(),'EN');ctx.draw();const panel=node(ctx,'step-compass'),confirm=node(ctx,'step-confirm');
  const radio=walk(panel).find(n=>n.value==='STEP_N');radio.checked=true;radio.onchange();
  if(mode==='revision')ctx.client.view.revision++;
  if(mode==='game')ctx.client.gameId='c'.repeat(32);
  if(['pending','fault','busy'].includes(mode))ctx.client[mode]=true;
  if(mode==='handoff')ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};
  if(mode==='withdrawn')ctx.client.view.battle.stepOptions=ctx.client.view.battle.stepOptions.slice(1);
  if(mode==='redraw')ctx.draw();
  confirm.onclick();assert.deepEqual(ctx.sent,[]);
});

test('sparse compass disables unavailable directions and resets selected choice at revision',()=>{
  const view=stepView();view.battle.legal=['STEP_NE','END_TURN'];view.battle.stepOptions=[{order:'STEP_NE',cost:10,reactors:[]}];
  assert.equal(validateCampaignView(view),view);const ctx=context(view,'EN');ctx.draw();
  const panel=node(ctx,'step-compass'),radios=walk(panel).filter(n=>n.type==='radio');
  assert.equal(radios.filter(n=>n.disabled).length,7);
  const option=radios.find(n=>n.value==='STEP_NE');option.checked=true;option.onchange();
  assert.ok(node(ctx,'step-preview').textContent.includes('10 ft'));
  panel.open=true;panel.ontoggle();ctx.draw();assert.equal(node(ctx,'step-compass').open,true);
  ctx.client.view.revision++;ctx.draw();assert.equal(node(ctx,'step-confirm').disabled,true);
  const stale=node(ctx,'step-confirm');ctx.client.view={phase:'HANDOFF',revision:9,seat:'p2'};ctx.draw();stale.onclick();
  assert.equal(node(ctx,'step-compass'),undefined);assert.deepEqual(ctx.sent,[]);
});
