import test from 'node:test';
import assert from 'node:assert/strict';
import {context,walk,buttons,surgeView} from './campaign-surge-fixture.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const spell='spell:hellish-rebuke';
function viewFor(grouped=false) {
  const view=surgeView(grouped);view.company.heroes[0].basis='WARLOCK';
  view.runtime.slots=[{circle:1,used:0,maximum:2,shortRestRecovery:1}];
  Object.assign(view.battle,{reaction:true,legal:['HELLISH_REBUKE','DECLINE_REBUKE'],
    rebuke:{attacker:grouped?'resident:opening':'npc',damage:4,dc:13}});return view;
}
const node=(ctx,id)=>walk(ctx.nodes.get('campaign-sheet')).find(n=>n.id===id);
for(const locale of ['RU','EN']) for(const grouped of [false,true]) {
  test(locale+' rebuke has explicit resource choice and exact accept/decline '+grouped,()=>{
    for(const accept of [true,false]) {
      const view=viewFor(grouped),before=structuredClone(view),ctx=context(view,locale);ctx.draw();
      const t=words[locale],actions=ctx.nodes.get('campaign-actions'),root=ctx.nodes.get('campaign-sheet');
      assert.deepEqual(ctx.sent,[]);assert.deepEqual(view,before);
      assert.ok(root.textContent.includes(t.HELLISH_REBUKEHelp));
      assert.ok(root.textContent.includes(t.rebukeDecision));assert.ok(root.textContent.includes('Keeper'));
      assert.ok(root.textContent.includes(t.rebukeIncomingDamage));assert.ok(root.textContent.includes('4'));
      assert.equal(actions.textContent.includes(t.acceptReaction),false);assert.equal(actions.textContent.includes(t.declineReaction),false);
      const button=buttons(actions).find(b=>b.textContent===t[accept?'castRebuke':'declineRebuke']);
      assert.equal(buttons(actions).length,2);assert.equal(actions.textContent.includes(t.CONTINUE),false);
      assert.ok(button);assert.equal(button.attributes['aria-describedby'],'rebuke-title rebuke-decision rebuke-effect');
      button.onclick();assert.deepEqual(ctx.sent,[{verb:'REACT',input:{accept,spell}}]);
    }
  });
  test(locale+' language reload and foreign-seat handoff never submit or reveal choice '+grouped,()=>{
    const view=viewFor(grouped),ctx=context(view,locale);ctx.draw();
    ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();ctx.draw();assert.deepEqual(ctx.sent,[]);
    view.battle.next='p2';ctx.draw();
    assert.equal(node(ctx,'rebuke-decision'),undefined);assert.equal(node(ctx,'rebuke-help'),undefined);
    assert.equal(ctx.nodes.get('campaign-actions').textContent.includes(words[ctx.state.locale].declineRebuke),false);
    ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};ctx.draw();
    assert.equal(ctx.nodes.get('campaign-sheet').textContent.includes('Keeper'),false);assert.deepEqual(ctx.sent,[]);
  });
  test(locale+' distinct rebuke result retains positive damage on successful save '+grouped,()=>{
    for(const [success,automaticFailure,key] of [[true,false,'rebukeHalfDamage'],[false,false,'rebukeFullDamage'],[false,true,'rebukeFullDamage']]) {
      const view=viewFor(grouped);delete view.battle.rebuke;
      Object.assign(view.battle,{reaction:false,legal:['END_TURN'],rebukeResult:{target:grouped?'resident:opening':'npc',dc:13,success,automaticFailure,damage:success?5:11}});
      const ctx=context(view,locale);ctx.draw();const result=node(ctx,'rebuke-result');
      assert.ok(result);assert.equal(result.attributes.role,'status');
      for(const text of [words[locale]['spell:hellish-rebuke'],'Keeper',String(success?5:11),
        words[locale][automaticFailure?'saveAutomaticFailure':key]]) assert.ok(result.textContent.includes(text),text);
      assert.deepEqual(ctx.sent,[]);
      ctx.client.view={phase:'HANDOFF',revision:8,seat:'p2'};ctx.draw();assert.equal(node(ctx,'rebuke-result'),undefined);
    }
  });
}
for (const locale of ['RU','EN']) test(locale+' urgent offer and result precede skin, narration, battle facts and sheet',()=>{
  const view=viewFor(true),ctx=context(view,locale),t=words[locale];
  view.company.heroes[0].skin='A lengthy world identity';
  view.answer={kind:'SCENE',reply:'A long older scene',development:''};
  ctx.draw();
  const root=ctx.nodes.get('campaign-sheet'),offer=node(ctx,'rebuke-offer');
  assert.equal(root.children[1].tagName,'h2');assert.equal(root.children[2],offer);
  assert.equal(node(ctx,'rebuke-decision').parent,offer);
  assert.equal(node(ctx,'rebuke-effect').parent,offer);
  assert.ok(offer.textContent.includes(t.rebukeEffect+' 13.'));
  assert.ok(node(ctx,'rebuke-decision').textContent.includes(t.rebukeRemaining+' 2 → 1.'));
  view.runtime.slots[0].used=1;ctx.draw();
  assert.ok(node(ctx,'rebuke-decision').textContent.includes(t.rebukeRemaining+' 1 → 0.'));
  assert.equal(node(ctx,'rebuke-help').parent.tagName,'details');
  assert.ok(root.children.slice(3).every(child=>child.tagName==='details'));
  assert.ok(root.textContent.includes('A long older scene'));
  assert.ok(root.textContent.includes(t.sheet));assert.ok(root.textContent.includes(t.rebukeBattleDetails));
  delete view.battle.rebuke;
  Object.assign(view.battle,{reaction:false,next:'npc',acting:'resident:opening',legal:['NPC_STEP'],
    rebukeResult:{target:'resident:opening',dc:13,success:true,automaticFailure:false,damage:5}});
  ctx.draw();const result=node(ctx,'rebuke-result');
  assert.equal(root.children[2],result);
  assert.equal(root.children[0].textContent,t.rebukeNow);
  assert.ok(result.textContent.includes(t.damage+': 5'));
  assert.ok(result.textContent.includes(t.dc+' 13'));
  assert.ok(result.textContent.includes(t.battleNext+': Keeper'));
  assert.ok(buttons(root).some(b=>b.textContent===t.CONTINUE));
  assert.ok(!buttons(ctx.nodes.get('campaign-actions')).some(b=>b.textContent===t.CONTINUE));
  assert.deepEqual(ctx.sent,[]);
});
for(const locale of ['RU','EN']) for(const grouped of [false,true]) {
  test(locale+' resolved reaction preserves turn actions, speech, and post-combat continuation '+grouped,()=>{
    const view=viewFor(grouped),ctx=context(view,locale),t=words[locale];delete view.battle.rebuke;
    Object.assign(view.battle,{reaction:false,canAct:true,legal:['DASH','DODGE','END_TURN'],
      rebukeResult:{target:grouped?'resident:opening':'npc',dc:13,success:false,automaticFailure:false,damage:11}});
    ctx.draw();const root=ctx.nodes.get('campaign-sheet'),actions=ctx.nodes.get('campaign-actions');
    assert.equal(walk(root).filter(n=>n.id==='rebuke-result').length,1);
    for(const key of ['DASH','DODGE','END_TURN']) assert.ok(buttons(actions).some(b=>b.textContent===t[key]));
    assert.ok(walk(root).some(n=>n.id==='turn-compose'));
    view.battle.ended=true;view.battle.outcome='duelWon';view.battle.legal=[];
    ctx.draw();assert.ok(walk(root).some(n=>n.id==='turn-compose'));
    assert.ok(buttons(root).some(b=>b.textContent===t.CONTINUE));
    assert.ok(node(ctx,'rebuke-result').textContent.includes(t.duelWon));
    ctx.state.review={seat:view.seat,kind:'FREE',words:'A new intention',thread:null};ctx.state.reviewRevision=view.revision;
    ctx.draw();assert.ok(buttons(actions).some(b=>b.textContent===t.confirm));assert.deepEqual(ctx.sent,[]);
  });
  test(locale+' world spell names survive the compact reaction and live language switch '+grouped,()=>{
    const view=viewFor(grouped),ctx=context(view,locale),name=locale==='RU'?'Гнев фонаря':'Lantern wrath';
    view.company.worldTerms={locale,names:{[spell]:name}};ctx.draw();
    assert.ok(node(ctx,'rebuke-offer').textContent.includes(name));
    const action=buttons(ctx.nodes.get('campaign-actions')).find(b=>b.textContent===words[locale].castRebuke);
    assert.ok(action);assert.ok(action.attributes['aria-describedby'].includes('rebuke-title'));
    assert.equal(node(ctx,'rebuke-title').textContent,name);
    ctx.state.locale=locale==='RU'?'EN':'RU';ctx.draw();
    assert.ok(node(ctx,'rebuke-offer').textContent.includes(words[ctx.state.locale][spell]));
    assert.deepEqual(ctx.sent,[]);
  });
}
