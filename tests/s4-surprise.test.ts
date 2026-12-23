import test from 'node:test';
import assert from 'node:assert/strict';
import {beginEncounter,createGame,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildCharacter,classToArchetype,type ClassId} from '../src/classes.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView} from '../src/party-combat.ts';
import {proficiency} from '../packages/rules-engine/index.ts';
import {createClassBalanceAdapter} from '../scripts/live-balance.ts';
const high:RNG=(_min,max)=>max;
function hero(id:string,cls:ClassId='fighter'):Session{
 const g=startSession(createGame({heroName:id,setting:'fantasy',tone:'heroic',worldPrompt:'Coastal town',lines:'',veils:'',locale:'en-US',archetype:classToArchetype(cls),classId:cls,strictDnd2024:true},high));
 g.pilot!.sheet=buildCharacter({classId:cls,level:5});g.hero.level=5;g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;g.hero.stats={...g.pilot!.sheet.abilities};return g;
}
function rolls(values:number[]){const calls:number[]=[];const rng:RNG=(min,max)=>{const n=values.shift()??min;assert.ok(n>=min&&n<=max);calls.push(n);return n;};return {calls,rng};}

test('real party initiative applies Surprise to either side and cancels Advantage once',()=>{
 const actors={a:hero('A'),b:hero('B')};actors.a.pilot!.sheet.abilities.dex=20;actors.a.hero.stats.dex=20;
 const {rng,calls}=rolls([18,7,11,16,4,9]);
 const c=beginPartyCombat(actors,rng,{opening:{a:{surprised:true,reason:'Unaware of the ambush'},'npc-guard':{surprised:true,reason:'Did not notice the second group'},'npc-mage':{surprised:true,advantage:true,reason:'Unaware, with an explicit Initiative advantage'}}});
 assert.equal(c.state.initiative.find(e=>e.actorId==='a')!.face,7);
 assert.equal(c.state.initiative.find(e=>e.actorId==='npc-guard')!.face,4);
 assert.equal(c.state.initiative.find(e=>e.actorId==='npc-mage')!.face,9);
 assert.deepEqual(calls.slice(0,6),[18,7,11,16,4,9]);
 assert.equal(partyCombatView(c,actors,'a').initiative.find(e=>e.actorId==='a')!.surprised,true);
 assert.equal(c.state.actors.a.reactionAvailable,true,'Surprise must not revoke a Reaction before the first turn');
 assert.equal(c.state.initiative.length,4,'Every participant retains its initiative entry and first turn');
 const active=partyCombatView(c,actors,'a').active!;
 assert.ok(active&&partyCombatView(c,actors,active).actions.some(a=>a.id==='dodge'));
 partyCombatStep(c,actors,active,'dodge',(_min,max)=>max);
 assert.equal(c.state.ledger.action,'Dodge');
});

test('Invisible initiative Advantage cancels Surprise in the real party constructor',()=>{
 const actors={a:hero('A')};actors.a.hero.conditions=['Invisible'];
 const {rng,calls}=rolls([17,2,3]);
 const c=beginPartyCombat(actors,rng,{opening:{a:{surprised:true,reason:'Invisible but unaware that combat started'}}});
 assert.equal(c.state.initiative.find(e=>e.actorId==='a')!.face,17);
 assert.deepEqual(calls.slice(0,3),[17,2,3]);
 assert.equal(c.state.actors.a.reactionAvailable,true);
});

test('real solo encounters accept both sides awareness and preserve the normal turn',()=>{
 const base=createClassBalanceAdapter('fighter',5,'moderate',true,true).create(high);base.enemy=undefined;
 const {rng,calls}=rolls([19,17,15]);
 const g=beginEncounter(base,'moderate',rng,{hero:{surprised:true,advantage:true,reason:'Distracted despite a tactical advantage'},enemy:{surprised:true,reason:'Unaware of the threat'}});
 assert.equal(g.initiative.hero,19+Math.floor((g.hero.stats.dex-10)/2)+proficiency(g.hero.level));
 assert.equal(g.initiative.enemy,15+(g.enemy?.dexMod??0));
 assert.deepEqual(calls.slice(0,3),[19,17,15]);
 assert.equal(g.enemy?.round,1);
 assert.equal(g.reactionUsed,false);
 assert.equal(g.classCombat?.normalActions,1);
 assert.ok(createClassBalanceAdapter('fighter',5,'moderate',true,true).actions(g).some(a=>a.id==='move'),'A melee hero can approach on its first full turn');
 assert.equal(g.encounterOpening,undefined,'Awareness is consumed by this encounter, not reused for the next one');
});

test('unknown actors and missing reasons are rejected before live construction mutates a session',()=>{
 const actors={a:hero('A')},before=structuredClone(actors);
 assert.throws(()=>beginPartyCombat(actors,high,{opening:{ghost:{surprised:true,reason:'Unknown participant'}}}),/Unknown encounter/);
 assert.throws(()=>beginPartyCombat(actors,high,{opening:{a:{surprised:true,reason:''}}}),/actual source/);
 assert.deepEqual(actors,before);
});
