import test from 'node:test';
import assert from 'node:assert/strict';
import {createClassBalanceAdapter,seededRng} from '../scripts/live-balance.ts';
import {combatAdvice} from '../scripts/smoke-advice.mjs';
import {legalActions,recommendBattleAction,view} from '../src/game.ts';
import {sessionView} from '../src/session.ts';
import {projectSoloPlayerView} from '../src/player-visibility.ts';
import type {Action} from '../src/contract.ts';

for(const locale of ['ru-RU','en-US'] as const)for(const strict of [true,false]){
  test(`structured advice follows real legal transitions without mutating ${locale} strict=${strict}`,()=>{
    for(const classId of ['barbarian','bard','cleric','druid','fighter','monk','paladin','ranger','rogue','sorcerer','warlock','wizard'] as const){
      const adapter=createClassBalanceAdapter(classId,3,'low',true,strict),rng=seededRng(101);
      let game=adapter.create(rng);game.config.locale=locale;
      for(let step=0;step<4;step++){
        const before=structuredClone(game),offered=legalActions(game),expected=recommendBattleAction(game,offered);
        assert.ok(expected,`${classId}: expected a genuine combat recommendation at step ${step}`);
        const rawAdvice=combatAdvice(view(game).actions);
        assert.equal(rawAdvice.id,expected.id);assert.equal(rawAdvice.recommendation.reason,expected.reason);
        const state=sessionView(game),advice=combatAdvice(state.actions);
        assert.equal(advice.id,expected.id);
        assert.ok(offered.some(action=>action.id===advice.id),`${classId}: recommended action is legal`);
        assert.deepEqual(game,before,'Projection and recommendation cannot spend resources or mutate the encounter');
        const publicAdvice=combatAdvice(projectSoloPlayerView(state,game).actions);
        assert.equal(publicAdvice.id,advice.id);
        assert.equal(combatAdvice(JSON.parse(JSON.stringify(state.actions))).id,advice.id,'Structured advice survives the actual JSON boundary');
        game=adapter.act(game,advice.id,rng);
        if(!game.enemy)break;
      }
    }
  });
}

test('smoke advice checks structured meaning and visible reason independently of any prefix or language',()=>{
  for(const reason of ['Держите дистанцию.','Hold position.','保持距离。']){
    const action:Action={id:'attack',label:'Arbitrary label',suggested:true,recommendation:{reason},detail:`↳ ${reason}`};
    assert.equal(combatAdvice([action]),action);
    for(const detail of ['Совет: misleading text','Advice: misleading text',''])assert.throws(()=>combatAdvice([{...action,detail}]));
  }
});

test('smoke rejects absent, ambiguous, unstructured and empty recommendations',()=>{
  const action:Action={id:'attack',label:'Attack',suggested:true,recommendation:{reason:'Hold position.'},detail:'Hold position.'};
  for(const actions of [[],[{...action,suggested:false}],[action,{...action,id:'guard'}],[{...action,recommendation:undefined}],[{...action,recommendation:{reason:''}}],[{...action,recommendation:{reason:' '},detail:' '}]] as Action[][])
    assert.throws(()=>combatAdvice(actions));
  assert.throws(()=>combatAdvice([{...action,recommendation:undefined,detail:'Совет: Attack. Advice: Attack.'}]));
});

test('structured advice passes through the same hidden-mechanics redaction as visible details',()=>{
  for(const locale of ['ru-RU','en-US'] as const){
    const adapter=createClassBalanceAdapter('fighter',3,'low',true,true),game=adapter.create(seededRng(101));
    game.config.locale=locale;
    const state=sessionView(game),action=combatAdvice(state.actions);
    const hidden='Enemy AC 827 / DC 937 / 731/899 HP';
    action.recommendation.reason=hidden;action.detail=hidden;
    const before=structuredClone({game,state});
    const safe=combatAdvice(projectSoloPlayerView(state,game).actions);
    assert.ok(!/827|937|731|899/u.test(safe.recommendation.reason));
    assert.equal(safe.recommendation.reason,safe.detail);
    assert.deepEqual({game,state},before);
  }
});
