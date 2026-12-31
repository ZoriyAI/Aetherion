import test from 'node:test';
import assert from 'node:assert/strict';
import {words} from '../src/browser/campaign-words.mjs';
import {combatAnswer} from '../src/browser/campaign-check-display.mjs';
import {surgeView,context} from './campaign-surge-fixture.mjs';

test('static campaign labels contain only their selected alphabet',()=>{
  for(const [locale,wrongScript] of [['RU',/\p{Script=Latin}/u],['EN',/\p{Script=Cyrillic}/u]]) {
    const mixed=Object.entries(words[locale]).filter(([,value])=>wrongScript.test(value)).map(([key])=>key);
    assert.deepEqual(mixed,[],locale);
  }
});

const examples=[
  [false,'Вы хотите завершить ход? Пока ничего не произошло. Выберите действие или уточните намерение.',
    'Do you want to end your turn? Nothing has happened yet. Select an action or clarify your intent.'],
  [true,'Завершить ход? Пока ничего не произошло.','Do you want to end your turn? Nothing has happened yet.'],
  [true,'Безоружный удар. Цель — Ли. E.? Пока ничего не произошло.',
    'Do you want to make an Unarmed Strike? Target: Ли. E.. Nothing has happened yet.'],
  [true,'Уточните действие и цель. Пока ничего не произошло.','Please clarify the action and its target. Nothing has happened yet.'],
  [false,'Коварную атаку можно выбрать после подходящего попадания, до броска урона. Что вы хотите сделать?',
    'You can choose Sneak Attack after a qualifying hit, before rolling damage. What would you like to do?'],
];
for (const [from,to] of [['RU','EN'],['EN','RU']]) {
  test(from+' to '+to+' localizes stored orders in place, including names and punctuation, without a second request',()=>{
    for (const [party,ru,en] of examples) {
      const view=surgeView(party),phrases={RU:ru,EN:en};
      if(party) {
        view.battle.members[1].name=view.world.person='Ли. E.';
        view.battle.legal.push('STRIKE:resident:opening');
      }
      if(ru.startsWith('Коварную'))view.company.heroes[0].basis='ROGUE';
      view.answer={kind:'ASK',reply:phrases[from],development:''};
      const before=structuredClone(view),ctx=context(view,from);ctx.draw();
      ctx.state.locale=to;ctx.draw();
      const body=ctx.nodes.get('campaign-sheet').textContent;
      assert.ok(body.includes(phrases[to]),phrases[to]);assert.ok(!body.includes(phrases[from]));
      assert.deepEqual(ctx.sent,[]);assert.deepEqual(view,before);
      const display=v=>combatAnswer(v,k=>words[to][k]);
      for(const patch of [{kind:'SCENE'},{development:'quoted'},{reply:'«'+phrases[from]+'»'},{reply:phrases[from]+'!'}]) {
        const answer={...view.answer,...patch};assert.deepEqual(display({...view,answer}),answer);
      }
      for(const patch of [{battle:null},{battle:{...view.battle,ended:true}},{phase:'HANDOFF'},{pending:{kind:'FREE'}}]) {
        assert.deepEqual(display({...view,...patch}),view.answer);
      }
    }
  });
}
test('a target prompt requires the exact current target of a legal action',()=>{
  const view=surgeView(true);
  view.answer={kind:'ASK',reply:examples[2][1],development:''};
  const display=()=>combatAnswer(view,k=>words.EN[k]);
  assert.equal(display(),view.answer);
  view.battle.legal.push('STRIKE:resident:opening');
  assert.equal(display(),view.answer);
});
test('all active duel, group and targeted prompts survive a RU/EN round trip without reinterpreting names',()=>{
  const name='Ника $& {0}. Н.';
  const keys=Object.keys(words.RU).filter(key=>/^(duel|self|aim)Ask[A-Z]/u.test(key));
  assert.equal(keys.length,57);
  assert.ok(keys.includes('aimAskHELP_STABILIZE'));
  for(const key of keys) {
    const [type,order]=key.split('Ask'),view=surgeView(type!=='duel');
    const target=type==='aim';
    const targetId=order==='HELP_STABILIZE' ? 'p2' : 'resident:opening';
    if (target && targetId==='p2') {
      view.company.heroes.push({seat:'p2',character:name,basis:'WIZARD'});
      view.battle.members.push({id:'p2',name,x:0,y:5,down:true});
    } else if (target) view.battle.members[1].name=name;
    view.battle.legal=[target ? order+':'+targetId : order];
    const phrase=locale=>words[locale][key].replace('{0}',()=>name);
    for(const [from,to] of [['RU','EN'],['EN','RU']]) {
      view.answer={kind:'ASK',reply:phrase(from),development:''};
      assert.equal(combatAnswer(view,k=>words[to][k]).reply,phrase(to),key);
      assert.equal(view.answer.reply,phrase(from));
    }
  }
});
