import test from 'node:test';
import assert from 'node:assert/strict';
import {focusSeed,strategyActions,focusedSourceHashes,focusCells} from '../scripts/focused-balance.ts';
import {createClassBalanceAdapter,runTrial,seededRng} from '../scripts/live-balance.ts';

test('focused policy retains pending/reaction/death commands and removes only explicit healing',()=>{
 const ids=['roll','accept-roll','death-save','reaction:take-hit','class:end-turn','attack','class:spell:bard:vicious-mockery','class:spell:cleric:guiding-bolt','potion','class:spell:bard:healing-word','class:spell:cleric:cure-wounds','class:fighter:second-wind','class:paladin:lay-on-hands'];
 const actions=ids.map(id=>({id,label:id}));
 assert.deepEqual(strategyActions(actions,'no-healing').map(a=>a.id),ids.slice(0,8));
 assert.equal(strategyActions(actions,'live'),actions);
 assert.equal(strategyActions(actions,'reference-legal'),actions);
});
test('area-first preserves a legal Shatter decision before selecting its affected minion',()=>{
 const actions=['target-minion','class:spell:bard:shatter','roll','potion'].map(id=>({id,label:id}));
 assert.deepEqual(strategyActions(actions,'area-first').map(a=>a.id),['class:spell:bard:shatter','roll','potion']);
 const absent=actions.filter(a=>!a.id.endsWith(':shatter'));
 assert.equal(strategyActions(absent,'area-first'),absent);
});
test('real Bard fixture exposes the target-switch tradeoff without changing game state',()=>{
 const adapter=createClassBalanceAdapter('bard',3,'boss',true,true),rng=seededRng(101),game=adapter.create(rng);
 const before=structuredClone(game),offered=adapter.actions(game);
 assert.ok(offered.some(a=>a.id==='class:spell:bard:shatter'));
 assert.ok(offered.some(a=>a.id==='target-minion'));
 assert.ok(strategyActions(offered,'area-first').some(a=>a.id==='class:spell:bard:shatter'));
 assert.deepEqual(game,before,'Constraining the bot must not mutate the actual encounter');
 const selected=adapter.act(game,'target-minion',rng);
 assert.ok(!adapter.actions(selected).some(a=>a.id==='class:spell:bard:shatter'),'The actual main-centered spell becomes unavailable after choosing the minion');
});
test('focused trials reproduce real strict initialization and outcomes for the same seeds',()=>{
 for(const cell of focusCells){
  const adapter=createClassBalanceAdapter(cell.classId,cell.level,cell.difficulty,true,true);
  const seed=focusSeed(101,cell.classId,cell.level,cell.difficulty,0);
  const fixture=adapter.create(seededRng(seed));
  assert.equal(fixture.config.strictDnd2024,true);assert.equal(fixture.tempHP,0);
  const constrained={...adapter,actions:(g:typeof fixture)=>strategyActions(adapter.actions(g),'no-healing')};
  const first=runTrial(constrained,seed,'live',300),second=runTrial(constrained,seed,'live',300);
  assert.deepEqual(first,second);assert.ok(['won','lost','diversion'].includes(first.status),first.reason);
  assert.ok(first.initializationDraws>0);
  assert.ok(Object.keys(first.actions).every(id=>strategyActions([{id,label:id}],'no-healing').length===1));
 }
});
test('focused evidence stamps actual transitive game dependencies plus independent Python baseline',()=>{
 const hashes=focusedSourceHashes();
 for(const path of ['src/game.ts','src/session.ts','src/class-actions.ts','scripts/live-balance.ts','scripts/focused-balance.ts','docs/balance-v14.csv','scripts/matrix-report.py','scripts/v10-parity.py','scripts/v14_master_dnd2024_world_physics_sim.py'])assert.match(hashes[path],/^[a-f0-9]{64}$/);
 assert.notEqual(focusSeed(101,'bard',3,'boss',0),focusSeed(101,'bard',3,'boss',1));
 assert.notEqual(focusSeed(101,'bard',3,'boss',0),focusSeed(202,'bard',3,'boss',0));
});
test('a cleric receives a legal gesture suggestion, never automatic hand or slot changes',async()=>{
 const {recommendBattleAction}=await import('../src/game.ts')
 const adapter=createClassBalanceAdapter('cleric',1,'high',true,true),rng=seededRng(101)
 let g=adapter.create(rng)
 for(let i=0;i<4;i++){
  const original=structuredClone(g),allowed=adapter.actions(g),choice=recommendBattleAction(g,allowed)
  assert.deepEqual(g,original)
  assert.ok(choice)
  if(choice.id==='class:equipment:stow-weapon'){
   assert.ok(!allowed.some(a=>a.id.endsWith(':guiding-bolt')))
   const next=adapter.act(g,choice.id,rng)
   assert.ok(adapter.actions(next).some(a=>a.id.endsWith(':guiding-bolt')))
   return
  }
  g=adapter.act(g,choice.id,rng)
 }
 assert.fail('a blocked cleric never received a useful hand suggestion')
})
test('the simulated caster finishes a public area declaration without deciding for a human',async()=>{
 const {tableBotFireball}=await import('../scripts/live-balance.ts')
 const {recommendBattleAction}=await import('../src/game.ts')
 for(const id of ['wizard','sorcerer'] as const){
  const adapter=createClassBalanceAdapter(id,5,'boss',true,true),rng=seededRng(101)
  let g=adapter.create(rng)
  for(let step=0;step<8&&!g.classCombat?.fireballAim;step++){
   const command=recommendBattleAction(g,adapter.actions(g))
   assert.ok(command);g=adapter.act(g,command.id,rng)
  }
  assert.ok(g.classCombat?.fireballAim)
  const list=adapter.actions(g),before=structuredClone(g)
  assert.equal(recommendBattleAction(g,list),undefined,'player owns this decision')
  const safe=tableBotFireball(list);assert.ok(safe?.aim)
  assert.ok(safe.aim.targets.length);assert.ok(safe.aim.targets.every(x=>x==='main'||x==='minion'))
  const unsafe=list.filter(a=>a.id==='class:aim:cancel'||a.aim?.casterHit)
  assert.equal(tableBotFireball(unsafe)?.id,'class:aim:cancel')
  assert.deepEqual(g,before)
  const result=runTrial(adapter,101,'live',300)
  assert.ok(['won','lost','diversion'].includes(result.status),JSON.stringify(result.reason))
  assert.ok(Object.keys(result.actions).some(k=>k.startsWith('class:aim:fireball:')))
 }
})
