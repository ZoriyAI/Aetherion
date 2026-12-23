import test from 'node:test';
import assert from 'node:assert/strict';
import {createClassBalanceAdapter,runTrial,seededRng,tableBotSpellRay} from '../scripts/live-balance.ts';
import {beginEncounter,recommendBattleAction} from '../src/game.ts';
import type {Action} from '../src/contract.ts';
import type {Game} from '../src/game.ts';

const actions=(ids:string[]):Action[]=>ids.map(id=>({id,label:id}));

test('the simulated caster selects only an offered beam target or explicit decline',()=>{
 const offered=actions(['class:spell-ray:decline','class:spell-ray:minion','class:spell-ray:main']);
 const before=structuredClone(offered);
 assert.equal(tableBotSpellRay(offered),offered[2]);
 assert.equal(tableBotSpellRay(offered.slice(0,2)),offered[1]);
 assert.equal(tableBotSpellRay(offered.slice(0,1)),offered[0]);
 assert.equal(tableBotSpellRay(actions(['attack','target-main','class:end-turn'])),undefined);
 assert.equal(tableBotSpellRay([]),undefined);
 assert.deepEqual(offered,before,'Selecting a test-bot decision must not alter the offered commands');
});

// These seeds exercise retargeting after the first ray kills the minion.
// Preserve both the actual occluded board and the unobstructed line of fire.
function openBoard(level:number){
 const adapter=createClassBalanceAdapter('warlock',level,'boss',true,true,false);
 return {...adapter,create:(rng:Parameters<typeof adapter.create>[0])=>{
  const g=adapter.create(rng);
  g.graph.find(n=>n.id===g.node)!.terrain={obstacles:[]};
  return beginEncounter(g,'boss',rng);
 }};
}
function awaitingBeam(){
 const adapter=openBoard(5),rng=seededRng(4240546759);
 let game=adapter.create(rng);
 for(let step=0;step<10;step++){
  if(game.classCombat?.pending?.attackSequence?.awaitingTarget)return {adapter,game,rng};
  const choice=recommendBattleAction(game,adapter.actions(game));
  assert.ok(choice,'The real fixture must reach its beam decision through ordinary offered actions');
  game=adapter.act(game,choice.id,rng);
 }
 assert.fail('The retained failure seed did not reach its beam target decision');
}

test('a real sequential spell still waits for a player decision before committing the next die',()=>{
 const {adapter,game}=awaitingBeam(),before=structuredClone(game),offered=adapter.actions(game);
 assert.equal(game.enemy?.minion?.hp,0);
 assert.equal(game.pending,undefined);
 assert.equal(recommendBattleAction(game,offered),undefined,'The gameplay recommender must preserve the player decision');
 const choice=tableBotSpellRay(offered);
 assert.equal(choice?.id,'class:spell-ray:main');
 assert.deepEqual(game,before,'The controller only selects a command');
 const draws:number[]=[];
 const next=adapter.act(game,choice!.id,(min)=>{draws.push(min);return min;});
 assert.equal(draws.length,1,'The next attack d20 is committed after the simulated actor submits its target');
 assert.equal(next.pending?.kind,'class:eldritch-blast');
 assert.equal(next.pending?.spellRayIndex,1);
 assert.equal(next.classCombat?.pending?.target,'main');
});

test('retained no-result seeds complete reproducibly through the real strict engine',()=>{
 const cases=[{level:5,seed:4240546759},{level:6,seed:2113472568},{level:7,seed:682657716},{level:8,seed:3006395288}];
 for(const {level,seed} of cases){
  const actual=createClassBalanceAdapter('warlock',level,'boss',true,true);
  const closed=runTrial(actual,seed,'live',300);
  assert.deepEqual(closed,runTrial(actual,seed,'live',300));
  assert.ok(['won','lost'].includes(closed.status));
  const adapter=openBoard(level);
  const first=runTrial(adapter,seed,'live',300),again=runTrial(adapter,seed,'live',300);
  assert.deepEqual(first,again,'Equal seeds must preserve complete results and RNG traces');
  assert.ok(['won','lost','diversion'].includes(first.status),JSON.stringify({level,seed,reason:first.reason}));
  // Death or a miss can now legitimately prevent a retarget. Use the same
  // observed first-ray kill across all four levels to exercise that branch.
  const retarget=runTrial(adapter,4240546759,'live',300);
  assert.ok(retarget.actions['class:spell-ray:main']>0,'A formerly missing beam decision must be submitted as an ordinary action');
 }
});

test('a missing offered beam command remains no-result without acting or drawing again',()=>{
 const {adapter,game}=awaitingBeam();
 let acts=0;
 const constrained={
  ...adapter,
  create:(rng:Parameters<typeof adapter.create>[0])=>{rng(1,20);return structuredClone(game);},
  actions:()=>[] as Action[],
  act:(g:Game)=>{acts++;return g;},
 };
 const result=runTrial(constrained,42,'live',300);
 assert.equal(result.status,'no-result');
 assert.equal(result.totalDraws,1);
 assert.equal(result.steps,0);
 assert.equal(acts,0);
 assert.deepEqual(result.actions,{});
 const reference=runTrial({...constrained,actions:()=>adapter.actions(game)},42,'reference-legal',300);
 assert.equal(reference.status,'no-result','The frozen reference policy does not acquire a new spell-casting strategy');
 assert.equal(acts,0);
});
