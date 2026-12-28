import test from 'node:test';
import assert from 'node:assert/strict';
import {martialView,flurryView,reactionView} from './campaign-martial-fixture.mjs';
import {context,walk,buttons} from './campaign-surge-fixture.mjs';
import {words} from '../src/browser/campaign-words.mjs';
const find=(ctx,id)=>walk(ctx.nodes.get('campaign-sheet')).find(node=>node.id===id);
function choose(ctx,action,variant,target) {
  const a=find(ctx,'martial-action');a.value=action;a.onchange();
  const v=find(ctx,'martial-variant');v.value=variant;v.onchange();
  if(target)find(ctx,'martial-target').value=target;
}
for(const locale of ['RU','EN']) for(const grouped of [false,true]) test(locale+' grouped selectors show localized independent variants and explicit costs '+grouped,()=>{
  const view=martialView(grouped),ctx=context(view,locale),before=structuredClone(view);ctx.draw();
  const root=ctx.nodes.get('campaign-sheet'),t=words[locale],form=find(ctx,'martial-strikes');
  assert.ok(form);assert.equal(form.attributes['aria-labelledby'],'martial-title');
  assert.equal(form.attributes['aria-describedby'],'martial-cost martial-help');
  assert.equal(find(ctx,'martial-action').children.length,3);
  const select=find(ctx,'martial-action');assert.ok(select.children.some(node=>node.textContent===t.martialFLURRY));
  for(const [action,variant] of [['ART','ART_DEX_FIXED'],['ART','ART_STR_DIE'],['ART','ART_WEAPON_DEX_2H'],['BONUS','BONUS_DEX_DIE'],['FLURRY','FLURRY_STR_FIXED']]) {
    choose(ctx,action,variant,grouped?'p2':null);
    assert.equal(find(ctx,'martial-cost').textContent,t['martial'+action+'Cost']);
    assert.equal(find(ctx,'martial-help').textContent,t[action==='FLURRY'?'martialFirstHelp':'martialHelp']);
    if(grouped) assert.ok(find(ctx,'martial-target').children.some(node=>node.value==='p2'&&node.textContent==='Companion'));
    assert.deepEqual(ctx.sent,[]);assert.deepEqual(view,before);
  }
  const shown=walk(root).filter(node=>['option','label','button'].includes(node.tagName)).map(node=>node.textContent).join(' ');
  assert.ok(!/ART_|BONUS_|FLURRY_|FOLLOW_|ACCEPT_ART_/.test(shown));
  assert.ok(!/ART_|BONUS_|FLURRY_|FOLLOW_|ACCEPT_ART_/.test(root.textContent));
  const text=find(ctx,'martial-cost').textContent+find(ctx,'martial-help').textContent;
  assert.ok(locale==='RU'?!/[A-Za-z]/.test(text):!/[А-Яа-яЁё]/.test(text));
  assert.equal(find(ctx,'martial-submit').attributes['aria-describedby'],'martial-cost martial-help');
  assert.equal(buttons(form).length,1);
  form.onsubmit({preventDefault(){}});form.onsubmit({preventDefault(){}});
  assert.deepEqual(ctx.sent,[{verb:'BATTLE',input:{order:'FLURRY_STR_FIXED'+(grouped?':p2':'')}}]);
});
for(const locale of ['RU','EN']) test(locale+' second strike is separate, optional and disappears behind handoff',()=>{
  const view=flurryView();view.battle.legal.unshift('ART_STR_DIE');
  const ctx=context(view,locale);ctx.draw();
  assert.equal(find(ctx,'martial-action').value,'FOLLOW');
  assert.equal(find(ctx,'martial-help').textContent,words[locale].martialFlurryHelp);
  assert.deepEqual(ctx.sent,[]);assert.equal(find(ctx,'flurry-remaining').attributes.role,'status');
  assert.equal(find(ctx,'flurry-remaining').textContent,words[locale].flurryRemaining);
  choose(ctx,'FOLLOW','FOLLOW_STR_FIXED');assert.equal(find(ctx,'martial-cost').textContent,words[locale].martialFOLLOWCost);
  assert.deepEqual(ctx.sent,[]);find(ctx,'martial-strikes').onsubmit({preventDefault(){}});
  assert.deepEqual(ctx.sent,[{verb:'BATTLE',input:{order:'FOLLOW_STR_FIXED'}}]);
  ctx.client.view={phase:'HANDOFF',revision:8,seat:'p1'};ctx.draw();
  for(const id of ['martial-strikes','martial-submit','flurry-remaining']) assert.equal(find(ctx,id),undefined);
});
for(const locale of ['RU','EN']) test(locale+' opportunity attack submits martial field only',()=>{
  const view=reactionView(),ctx=context(view,locale);ctx.draw();
  choose(ctx,'ART','ACCEPT_ART_WEAPON_DEX_DIE_2H');
  assert.equal(find(ctx,'martial-cost').textContent,words[locale].martialReactionCost);
  find(ctx,'martial-reactions').onsubmit({preventDefault(){}});
  assert.deepEqual(ctx.sent,[{verb:'REACT',input:{accept:true,martial:'ACCEPT_ART_WEAPON_DEX_DIE_2H'}}]);
});
test('with no second strike target the remaining status is visible without an invented target',()=>{
  const view=flurryView();view.battle.legal=['END_TURN'];const ctx=context(view,'EN');ctx.draw();
  assert.ok(find(ctx,'flurry-remaining'));assert.equal(find(ctx,'martial-strikes'),undefined);assert.deepEqual(ctx.sent,[]);
});

for(const locale of ['RU','EN']) test(locale+' every assembled martial term is present and uses the local script',()=>{
  const keys=Object.keys(words.RU).filter(key=>key.startsWith('martial')||key==='flurryRemaining');
  for(const key of keys) {
    const text=words[locale][key];assert.equal(typeof text,'string');assert.ok(text.length>0);
    assert.ok(locale==='RU'?!/[A-Za-z]/.test(text):!/[А-Яа-яЁё]/.test(text));
  }
  assert.match(words.RU.martialFLURRYCost,/одно бонусное действие и одно очко сосредоточенности/);
  assert.match(words.EN.martialFLURRYCost,/one Bonus Action and one Focus Point/);
  assert.match(words.RU.martialFlurryHelp,/Перемещение, другое действие или завершение хода отменяет/);
  assert.match(words.EN.martialFlurryHelp,/Moving, taking another action or ending your turn gives up/);
});
for(const locale of ['RU','EN']) test(locale+' compact options retain the full damage formula when switching variants',()=>{
  const ctx=context(martialView(),locale),t=words[locale];ctx.draw();
  const variant=find(ctx,'martial-variant'),detail=find(ctx,'martial-detail');
  assert.equal(variant.attributes['aria-describedby'],detail.id);assert.equal(detail.attributes['aria-live'],'polite');
  assert.equal(detail.textContent,t.martialSTR_DIE);
  const labels=variant.children.map(option=>option.textContent);
  assert.equal(new Set(labels).size,labels.length);assert.ok(labels.every(label=>label.length<=24));
  choose(ctx,'FLURRY','FLURRY_DEX_DIE');
  assert.equal(detail.textContent,t.martialDEX_DIE);assert.ok(detail.textContent.includes(t.martialDie));
  choose(ctx,'FLURRY','FLURRY_STR_FIXED');assert.equal(detail.textContent,t.martialSTR_FIXED);
  choose(ctx,'ART','ART_WEAPON_DEX_2H');assert.ok(detail.textContent.includes(t.martialTwoHands));
  assert.deepEqual(ctx.sent,[]);
});
