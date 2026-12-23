import test from 'node:test';
import assert from 'node:assert/strict';
import {createBalanceHero,beginEncounter,type RNG} from '../src/game.ts';
import {ensureClassCombat,loseClassConcentration,classHasConcentration} from '../src/class-actions.ts';
import {entangleRestrained,activeEntangle,entangleGroundContains,entangleEscape,entangleMovementAllowed} from '../src/solo-entangle.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {startSession,sessionAct,sessionView,type Session} from '../src/session.ts';
import type {Config} from '../src/contract.ts';
const low:RNG=min=>min,noRoll:RNG=()=>{throw new Error('Unexpected dice')};
function duel(locale:'ru-RU'|'en-US'='ru-RU'):Session{
 const config:Config={locale,setting:'fantasy',strictDnd2024:true,heroName:'Ива',archetype:'CASTER',classId:'druid',speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:'Лес',lines:'',veils:'',scope:'oneshot'};
 const g:Session=beginEncounter(startSession(createBalanceHero('CASTER',5,low,0,{...config,worldRoster:buildWorldRoster(config,'entangle-test')})),'low',low);g.enemy!.hp=g.enemy!.maxHp=200;ensureClassCombat(g);return sessionAct(g,'class:equipment:stow-weapon',undefined,noRoll);
}
const choices=(g:Session)=>sessionView(g).actions.filter(a=>a.id.startsWith('class:entangle:'));
test('Named area choices are read-only, localized, explicitly choose a slot, exclude caster, and never roll early',()=>{
 for(const locale of ['ru-RU','en-US'] as const){const g=duel(locale),before=structuredClone(g),actions=choices(g);assert.ok(actions.length);assert.deepEqual(g,before);assert.ok(actions.every(a=>/:(standard|pact)$/.test(a.id)));assert.match(actions[0].detail!,locale==='ru-RU'?/Концентрация/:/Concentration/);const cast=sessionAct(g,actions[0].id,undefined,low);assert.equal(cast.pending!.kind,'class:entangle');assert.equal(cast.classCombat!.normalActions,0);assert.equal(cast.pilot!.sheet.slots.standard[0],g.pilot!.sheet.slots.standard[0]-1);assert.deepEqual(cast.classCombat!.entanglePending!.saves.map(s=>s.target),['main']);assert.equal(entangleRestrained(cast,'main'),false);assert.doesNotMatch(JSON.stringify(sessionView(cast)),/entanglePending|automaticFailure/);const resolved=sessionAct(JSON.parse(JSON.stringify(cast)),'roll',undefined,noRoll);assert.equal(entangleRestrained(resolved,'main'),true);assert.equal(classHasConcentration(resolved),true);assert.deepEqual(g,before);}
});
test('Actual failed initial save persists until a successful Athletics Action or concentration loss; no repeated save on entry',()=>{
 const g=duel(),paid=sessionAct(g,choices(g)[0].id,undefined,low),resolved=sessionAct(paid,'roll',undefined,noRoll);let rolls=0;assert.equal(entangleEscape(resolved,'main',()=>{rolls++;return 20;}),true);assert.equal(rolls,1);assert.equal(entangleRestrained(resolved,'main'),false);assert.ok(activeEntangle(resolved));assert.equal(entangleEscape(resolved,'main',noRoll),false);loseClassConcentration(resolved);assert.equal(activeEntangle(resolved),undefined);
});
test('Range, components, concentration, action and actual slot boundaries reject forged casts without mutation',()=>{
 for(const mutate of [(g:Session)=>g.flags.push('silence'),(g:Session)=>g.flags.push('antimagic'),(g:Session)=>{g.pilot!.sheet.active.rage=true;},(g:Session)=>{g.pilot!.sheet.slotUsedThisTurn=true;},(g:Session)=>{g.classCombat!.normalActions=0;},(g:Session)=>{g.classCombat!.loadout.druid=[];}]){const g=duel(),id=choices(g)[0].id;mutate(g);const before=structuredClone(g);assert.equal(choices(g).length,0);assert.throws(()=>sessionAct(g,id,undefined,noRoll),/unavailable/);assert.deepEqual(g,before);}
});
test('Ground area has four 5-ft rows; elevated creatures excluded; expiry and terrain cost remain authoritative',()=>{
 const g=duel();g.classCombat!.entangle={origin:{x:0,y:0,z:0},dc:15,combatId:g.pilot!.combatSerial,expiresRound:g.enemy!.round+10,restrained:[]};const a=activeEntangle(g)!;assert.equal(entangleGroundContains(a,{x:15,y:15,z:0}),true);assert.equal(entangleGroundContains(a,{x:20,y:0,z:0}),false);assert.equal(entangleGroundContains(a,{x:0,y:0,z:5}),false);g.enemy!.round=a.expiresRound;assert.equal(activeEntangle(g),undefined);
});
test('Enemy spends an entire Action escaping; successful escape does not secretly grant an attack',()=>{
 const g=duel(),paid=sessionAct(g,choices(g)[0].id,undefined,low),resolved=sessionAct(paid,'roll',undefined,noRoll),hp=resolved.hero.hp;const end=sessionAct(resolved,'class:end-turn',undefined,(_min,max)=>max);assert.equal(end.hero.hp,hp);assert.equal(entangleRestrained(end,'main'),false);assert.match(end.chronicle.join('\n'),/Атлетика/);
});

test('Allied occupants make their actual initial STR save; caster exemption does not remove allied risk',async()=>{
 const {bindSupport}=await import('../src/solo-support.ts'),{hydrateSoloGrid}=await import('../src/solo-grid.ts');
 const g=duel();g.enemy!.zone=0;bindSupport(g,'order_light');hydrateSoloGrid(g);
 const action=choices(g).find(a=>a.kind==='danger');assert.ok(action);const paid=sessionAct(g,action.id,undefined,low);
 assert.deepEqual(paid.classCombat!.entanglePending!.saves.map(s=>s.target).sort(),['ally','main']);assert.equal(paid.classCombat!.entanglePending!.saves.some(s=>(s.target as string)==='self'),false);
 const resolved=sessionAct(JSON.parse(JSON.stringify(paid)),'roll',undefined,noRoll);assert.ok(entangleRestrained(resolved,'ally'));assert.ok(entangleRestrained(resolved,'main'));
});
test('Terrain route cost applies to the caster, and read-only movement projection never translates the ground',()=>{
 const g=duel();g.enemy!.zone=0;g.classCombat!.entangle={origin:{x:-20,y:0,z:0},dc:13,combatId:g.pilot!.combatSerial,expiresRound:11,restrained:[]};
 g.pilot!.sheet.originMechanics.speedFt=15;const before=structuredClone(g);assert.equal(entangleMovementAllowed(g,'move'),false);assert.deepEqual(g,before);assert.equal(entangleMovementAllowed(g,'dash'),true);
});
