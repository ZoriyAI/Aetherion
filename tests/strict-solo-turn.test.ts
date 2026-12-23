import test from 'node:test';
import assert from 'node:assert/strict';
import {act,beginEncounter,createGame,legalActions,recommendBattleAction,artifactStrike,view,type RNG} from '../src/game.ts';
import {buildCharacter,classToArchetype,type ClassId} from '../src/classes.ts';
import {initPilot} from '../src/progression.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {classMainActionAvailable,ensureClassCombat,type ClassGame} from '../src/class-actions.ts';
import type {Config} from '../src/contract.ts';

const low:RNG=lo=>lo,high:RNG=(_lo,hi)=>hi,hit:RNG=(lo,hi)=>hi===20?10:lo;
const copy=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
const ids=(g:ClassGame)=>legalActions(g).map(a=>a.id);
function encounter(cls:ClassId='fighter',strict=true,boss=false):ClassGame{
 const config:Config={locale:'en-US',setting:'fantasy',heroName:'Strict turn proof',archetype:classToArchetype(cls),classId:cls,speciesId:'dwarf',backgroundId:'sage',tone:'heroic',worldPrompt:'Open frontier',lines:'',veils:'',strictDnd2024:strict};
 let g=initPilot(createGame({...config,worldRoster:buildWorldRoster(config,'strict-solo-turn')},low)) as ClassGame;
 g.pilot!.sheet=buildCharacter({classId:cls,level:3,origin:{speciesId:'dwarf',backgroundId:'sage'}});
 g.hero.level=3;g.hero.stats={...g.pilot!.sheet.abilities};g.hero.hp=g.hero.maxHp=1000;
 g=beginEncounter(g,boss?'boss':'low',low) as ClassGame;
 // These isolated reducer fixtures prove turn/resource transitions, not balance.
 g.supportAllies=[];g.enemy!.minion=undefined;g.enemy!.hp=g.enemy!.maxHp=1000;g.enemy!.ac=10;g.enemy!.bonus=-100;g.enemy!.damageDice={count:1,sides:4,flat:0};g.enemy!.legendaryDamage=0;g.enemy!.zone=0;g.inventory.potion=0;
 ensureClassCombat(g);return g;
}
function attack(g:ClassGame):ClassGame{return act(act(g,'attack',undefined,hit),'roll',undefined,low) as ClassGame;}

test('strict boss damage crosses half HP without clamping, control clearing, teleport or same-turn immunity',()=>{
 let g=encounter('fighter',true,true);g.enemy!.hp=60;g.enemy!.maxHp=100;g.enemy!.stunned=2;g.enemy!.controlPenalty=2;
 g.modifiers.proof={sourceId:'proof',damageBonus:20,extraAttacks:1};
 g=act(g,'attack',undefined,hit) as ClassGame;const pending=copy(g.pending!),flat=Math.floor((g.hero.stats.str-10)/2)+20;
 assert.equal(pending.secondAttack,undefined);assert.equal(pending.damage,0);assert.equal(pending.criticalDamage,0);assert.equal(pending.weaponSequence!.remaining,1);
 g=act(g,'roll',undefined,hit) as ClassGame;
 assert.equal(g.enemy!.hp,60-2-flat);assert.ok(g.pending);assert.equal(g.pending.damage,0);assert.equal(g.pending.criticalDamage,0);assert.equal(g.pending.face,10);assert.equal(g.pending.weaponSequence!.remaining,0);
 g=act(g,'roll',undefined,low) as ClassGame;
 assert.equal(g.enemy!.hp,60-4-2*flat);
 assert.ok(g.enemy!.hp<50);assert.equal(g.enemy!.phase,1);assert.equal(g.enemy!.zone,0);assert.equal(g.enemy!.stunned,2);assert.equal(g.enemy!.controlPenalty,2);assert.equal(g.enemy!.phaseGateRound,undefined);assert.equal(g.enemy!.round,1);
});

test('strict lethal boss damage resolves the actual defeat without a protected half-HP stage',()=>{
 let g=encounter('fighter',true,true);g.enemy!.hp=60;g.enemy!.maxHp=100;
 g=artifactStrike(g,{damage:100,type:'radiant'},low) as ClassGame;
 assert.equal(g.enemy,undefined);assert.equal(g.phase,'epilogue');assert.ok(g.flags.includes('boss'));
});

test('an old cinematic gate flag cannot discard strict damage or skip the enemy turn',()=>{
 let g=encounter('fighter',true,true);g.enemy!.phaseGateRound=g.enemy!.round;g.enemy!.bonus=100;
 const hp=g.hero.hp;g=artifactStrike(g,{damage:7,type:'force'},high) as ClassGame;
 // The actual Sage origin may grant Shield. Resolve that genuine hit window
 // before asserting its damage, rather than treating the paused hit as skipped.
 if(g.shieldWindow)g=act(g,'reaction:take-hit',undefined,high) as ClassGame;
 assert.equal(g.enemy!.hp,993);assert.ok(g.hero.hp<hp);assert.equal(g.enemy!.round,2);
});

test('non-strict cinematic boss transition retains its half-HP stage, control clear and retreat',()=>{
 let g=encounter('fighter',false,true);g.enemy!.hp=60;g.enemy!.maxHp=100;g.enemy!.stunned=2;g.enemy!.controlPenalty=2;
 g=artifactStrike(g,{damage:30,type:'force'},low) as ClassGame;
 assert.equal(g.enemy!.hp,50);assert.equal(g.enemy!.phase,2);assert.equal(g.enemy!.zone,2);assert.equal(g.enemy!.stunned,0);assert.equal(g.enemy!.controlPenalty,0);assert.equal(g.enemy!.intent,'nova');
});

test('strict Attack leaves a legal Second Wind and movement on the same turn, then explicit end advances once',()=>{
 let g=encounter();g.hero.hp=1;const uses=g.pilot!.sheet.resources['second-wind'].remaining;
 g=attack(g);assert.equal(g.enemy!.round,1);assert.equal(classMainActionAvailable(g),false);assert.equal(view(g).rules!.actionAvailable,false);assert.ok(!ids(g).includes('attack'));
 assert.ok(ids(g).includes('class:fighter:second-wind'));assert.ok(ids(g).includes('move'));assert.ok(ids(g).includes('class:end-turn'));
 g=act(g,'class:fighter:second-wind',undefined,low) as ClassGame;
 assert.equal(g.hero.hp,5);assert.equal(g.pilot!.sheet.resources['second-wind'].remaining,uses-1);assert.equal(g.bonusUsed,true);assert.equal(g.enemy!.round,1);assert.ok(!ids(g).includes('class:fighter:second-wind'));
 g=act(g,'move',undefined,low) as ClassGame;assert.equal(g.enemy!.zone,1);assert.equal(g.movementUsed,true);assert.equal(g.enemy!.round,1);assert.equal(classMainActionAvailable(g),false);
 g=act(g,'class:end-turn',undefined,low) as ClassGame;assert.equal(g.enemy!.round,2);assert.equal(g.bonusUsed,false);assert.equal(g.movementUsed,false);assert.ok(classMainActionAvailable(g));assert.equal(view(g).rules!.actionAvailable,true);assert.ok(ids(g).includes('move'));
});

test('strict voluntary end is legal before spending the Action and does not fabricate a feature use',()=>{
 let g=encounter();const resources=copy(g.pilot!.sheet.resources);
 assert.ok(classMainActionAvailable(g));assert.ok(ids(g).includes('class:end-turn'));
 g=act(g,'class:end-turn',undefined,low) as ClassGame;
 assert.equal(g.enemy!.round,2);assert.deepEqual(g.pilot!.sheet.resources,resources);assert.ok(classMainActionAvailable(g));
});

test('strict class Action Surge after Attack grants precisely one extra non-Magic action without advancing the turn',()=>{
 let g=attack(encounter());assert.equal(g.enemy!.round,1);assert.ok(!ids(g).includes('attack'));
 g=act(g,'class:fighter:action-surge',undefined,low) as ClassGame;assert.ok(ids(g).includes('attack'));assert.equal(g.enemy!.round,1);
 g=attack(g);assert.equal(g.enemy!.round,1);assert.ok(!ids(g).includes('attack'));assert.ok(!ids(g).includes('class:fighter:action-surge'));
 g=act(g,'class:end-turn',undefined,low) as ClassGame;assert.equal(g.enemy!.round,2);
});

test('strict post-Attack turn survives JSON with spent Action and unspent Bonus Action, and the bot heals before ending',()=>{
 let g=encounter();g.hero.hp=1;g=copy(attack(g));
 assert.equal(g.enemy!.round,1);assert.equal(classMainActionAvailable(g),false);assert.equal(g.bonusUsed,false);
 assert.equal(recommendBattleAction(g)?.id,'class:fighter:second-wind');
 g=act(g,'class:fighter:second-wind',undefined,low) as ClassGame;
 const before=structuredClone(g);assert.throws(()=>act(g,'attack',undefined,high));assert.deepEqual(g,before);
});

test('strict weapon Attack may be followed by Healing Word without refreshing the Action or turn slot budget',()=>{
 let g=encounter('bard');g.hero.hp=1;const slots=g.pilot!.sheet.slots.standard[0];
 g=attack(g);assert.equal(g.enemy!.round,1);assert.ok(ids(g).includes('class:spell:bard:healing-word'));
 g=act(g,'class:spell:bard:healing-word',undefined,low) as ClassGame;
 assert.ok(g.hero.hp>1);assert.equal(g.enemy!.round,1);assert.equal(g.pilot!.sheet.slots.standard[0],slots-1);assert.equal(g.pilot!.sheet.slotUsedThisTurn,true);assert.equal(g.bonusUsed,true);
 assert.ok(!ids(g).includes('attack'));assert.ok(!ids(g).includes('class:spell:bard:healing-word'));
 g=act(g,'class:end-turn',undefined,low) as ClassGame;assert.equal(g.enemy!.round,2);assert.equal(g.pilot!.sheet.slotUsedThisTurn,false);
});

test('non-strict class adapter retains the previous automatic end after Attack',()=>{
 const g=attack(encounter('fighter',false));assert.equal(g.enemy!.round,2);
});

for(const cls of ['barbarian','bard','cleric','druid','fighter','monk','paladin','ranger','rogue','sorcerer','warlock','wizard'] as const)test(`strict ${cls} bot completes a real encounter with voluntary turn endings`,()=>{
 let g=encounter(cls);g.enemy!.hp=g.enemy!.maxHp=80;let commands=0,ends=0;
 while(g.enemy&&commands++<100){
  const suggestion=recommendBattleAction(g);assert.ok(suggestion,`${cls}: no action after command ${commands}`);
  assert.ok(ids(g).includes(suggestion.id),`${cls}: illegal bot action ${suggestion.id}`);
  if(suggestion.id==='class:end-turn')ends++;
  g=copy(act(g,suggestion.id,undefined,high) as ClassGame);
 }
 assert.equal(g.enemy,undefined,`${cls}: encounter did not complete`);assert.ok(commands<100);assert.ok(g.flags.includes('warden'));
 if(cls==='wizard'||cls==='ranger'||cls==='monk')assert.ok(ends>0,`${cls}: no explicit end exercised`);
});
