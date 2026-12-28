import test from 'node:test';
import assert from 'node:assert/strict';
import {martialView,flurryView,reactionView} from './campaign-martial-fixture.mjs';
import {context,walk} from './campaign-surge-fixture.mjs';

// Exercise the words inside closed native selectors as well as the visible formula.
// Each fixture offers one variant. Equipment legality belongs to the JVM tests.
const weapons=['STR','DEX'].flatMap(stat=>['','_DIE'].flatMap(die=>
  ['','_2H'].map(grip=>'ART_WEAPON_'+stat+die+grip)));
const attacks=['ART_STR_DIE','ART_DEX_DIE','ART_DEX_FIXED',...weapons];
const strikes=action=>['STR','DEX'].flatMap(stat=>['FIXED','DIE'].map(key=>[action,stat,key].join('_')));
const groups={
  action:[...attacks,...strikes('BONUS'),...strikes('FLURRY')],
  follow:strikes('FOLLOW'),
  reaction:attacks.map(key=>'ACCEPT_'+key)
};

function controls(locale,kind,key) {
  const reaction=kind==='reaction';
  const view=({action:martialView,follow:flurryView,reaction:reactionView})[kind]();
  view.battle.legal=[key,reaction?'DECLINE':'END_TURN'];
  const ctx=context(view,locale);ctx.draw();
  const nodes=walk(ctx.nodes.get('campaign-sheet'));
  const find=id=>nodes.find(node=>node.id===id);
  const form=find(reaction?'martial-reactions':'martial-strikes');
  const variant=find('martial-variant'),detail=find('martial-detail');
  assert.equal(variant.value,key);
  assert.equal(variant.children.length,1);
  assert.equal(variant.attributes['aria-describedby'],detail.id);
  assert.deepEqual(ctx.sent,[]);
  return {text:form.textContent,option:variant.children[0].textContent,formula:detail.textContent};
}

for(const locale of ['RU','EN']) for(const [kind,keys] of Object.entries(groups)) {
  test(locale+' '+kind+' keeps every Monk option and its damage formula in one language',()=>{
    const ru=locale==='RU',seen=new Set();
    assert.equal(keys.length,{action:19,follow:4,reaction:11}[kind]);
    for(const key of keys) {
      const {text,option,formula}=controls(locale,kind,key);
      assert.doesNotMatch(text,ru?/\p{Script=Latin}/u:/\p{Script=Cyrillic}/u,key);
      const stat=key.includes('_DEX')?(ru?'Ловкость':'Dexterity'):(ru?'Сила':'Strength');
      assert.ok(option.startsWith(stat+' · '),key);
      for(const value of [option,formula]) assert.equal(value.includes(ru?'1к6':'1d6'),key.includes('_DIE'),key);
      const signature=key.split('_')[0]+'|'+option;
      assert.ok(!seen.has(signature),'Two different strikes share a label within the same action: '+key);
      seen.add(signature);
    }
  });
}
