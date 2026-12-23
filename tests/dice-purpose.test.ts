import {test} from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore Browser presentation module has no separate generated declarations.
import {normalizePolyhedralResults,expandPolyhedralResults,diceResultBatches,dicePurposePalette,revealedDiceResults,publicSharedDiceResults} from '../web/dice-polyhedra.js';
import {act,createGame,beginEncounter,type Game} from '../src/game.ts';
import {startSession,sessionAct} from '../src/session.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import type {Config} from '../src/contract.ts';
const low=(lo:number)=>lo,high=(_lo:number,hi:number)=>hi;
const config:Config={heroName:'Alia',locale:'en-US',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',archetype:'STRIKER',strictDnd2024:true};

test('purpose metadata survives normalization, eight-body batches and percentile expansion without changing a result',()=>{
 const values=[{sides:20,value:17,purpose:'test'},...Array.from({length:8},()=>({sides:8,value:5,purpose:'damage'})),{sides:100,value:100,purpose:'percentile'}];
 assert.deepEqual(normalizePolyhedralResults(values),values);
 assert.deepEqual(diceResultBatches(values).flat(),values);
 assert.deepEqual(normalizePolyhedralResults({sides:8,results:[3,5],purpose:'healing'}),[{sides:8,value:3,purpose:'healing'},{sides:8,value:5,purpose:'healing'}]);
 const pair=expandPolyhedralResults(values.at(-1));
 assert.deepEqual(pair.map((die:any)=>die.purpose),['percentile','percentile']);
 assert.deepEqual(pair.map((die:any)=>dicePurposePalette(die).name),['violet','violet']);
});
test('only explicit supported purpose selects pigment, never a face count or a caption',()=>{
 for(const [purpose,color]of Object.entries({test:'gold',damage:'scarlet',healing:'emerald','hit-points':'emerald',concentration:'sapphire',inspiration:'sapphire'})){
  assert.equal(dicePurposePalette({sides:20,purpose}).name,color);
 }
 for(const sides of [4,6,8,10,12,20])assert.equal(dicePurposePalette({sides,value:1}),undefined);
 assert.equal(dicePurposePalette({sides:6,value:1,purpose:'heal-looking-label'}),undefined);
 assert.deepEqual(normalizePolyhedralResults([{sides:8,value:5,purpose:'unsupported'}]),[{sides:8,value:5}]);
 assert.equal(dicePurposePalette(revealedDiceResults({label:'Concentration / Healing / Damage',face:12})[0]),undefined);
});
test('shared dice use only public typed semantics, copy no actor/private fields, and retain unknown material',()=>{
 for(const kind of ['attack','death-save','saving-throw','ability-check']){
  const result=publicSharedDiceResults({actorId:'fixture-actor',kind,face:14,privateNote:'fixture-private'},undefined);
  assert.deepEqual(result,[{sides:20,value:14,purpose:'test'}]);
 }
 assert.deepEqual(publicSharedDiceResults({kind:'saving-throw',purpose:'concentration',face:7},undefined),[{sides:20,value:7,purpose:'concentration'}]);
 assert.deepEqual(publicSharedDiceResults({kind:'unknown',label:'healing inspiration',face:12},undefined),[{sides:20,value:12}]);
 assert.deepEqual(publicSharedDiceResults(undefined,{id:'fixture-roll',faces:[3,17]}),[{sides:20,value:3},{sides:20,value:17}]);
 assert.equal(publicSharedDiceResults(undefined,undefined),null);
});
test('a mixed actual attack keeps test and damage purposes, while healing has no manufactured d20',()=>{
 const result=revealedDiceResults({purpose:'test',face:17,rawFaces:[3,17],dice:[{sides:8,value:5},{sides:6,value:4}],dicePurposes:['damage',null]});
 assert.deepEqual(result,[{sides:20,value:3,purpose:'test'},{sides:20,value:17,purpose:'test'},{sides:8,value:5,purpose:'damage'},{sides:6,value:4}]);
 assert.deepEqual(revealedDiceResults({purpose:'healing',diceOnly:true,face:3,rawFaces:[3,4],dice:[{sides:4,value:3},{sides:4,value:4}],dicePurposes:['healing','healing']}),[{sides:4,value:3,purpose:'healing'},{sides:4,value:4,purpose:'healing'}]);
 assert.deepEqual(revealedDiceResults(undefined),[]);
});
test('actual potion and rest producers record the real healing dice and unchanged effects',()=>{
 let g=createGame(config,low);g.hero.hp=1;const draws:number[]=[];
 g=act(g,'potion',undefined,(lo,hi)=>{draws.push(hi);return lo;});
 assert.deepEqual(draws,[4,4]);assert.equal(g.hero.hp,5);
 assert.equal(g.lastRoll!.purpose,'healing');assert.equal(g.lastRoll!.diceOnly,true);
 assert.deepEqual(g.lastRoll!.dice,[{sides:4,value:1},{sides:4,value:1}]);assert.deepEqual(g.lastRoll!.dicePurposes,['healing','healing']);
 assert.deepEqual(revealedDiceResults(g.lastRoll).map((die:any)=>die.sides),[4,4]);
 g.phase='camp';g.hero.hp=1;g.shortRestDiceAvailable=true;draws.length=0;
 g=act(g,'rest:hit-die',undefined,(lo,hi)=>{draws.push(hi);return lo;});
 assert.deepEqual(draws,[10]);assert.equal(g.lastRoll!.purpose,'hit-points');assert.equal(g.lastRoll!.diceOnly,true);
});
test('actual trap save, its damage, Concentration and Heroic Inspiration carry distinct purposes',()=>{
 let g=createGame(config,low);g.hero.hp=g.hero.maxHp=50;
 const cache=g.pois.find(p=>p.id==='harbor:cache')!;cache.state='noticed';
 g.role.concentration='shield-of-faith';g.role.concentrationRounds=100;
 g=act(g,'poi:harbor:cache',undefined,low);
 g=act(g,'roll',undefined,low);
 assert.equal(g.lastRoll!.purpose,'test');assert.deepEqual(g.lastRoll!.dicePurposes,['damage']);
 g=act(g,'reveal-roll',undefined,low);assert.equal(g.lastRoll!.purpose,'concentration');
 g=act(g,'inspiration-reroll',undefined,high);assert.equal(g.lastRoll!.purpose,'inspiration');
});
test('actual class Second Wind records its true d10 as healing without extra RNG',()=>{
 const c:Config={...config,classId:'fighter',backgroundId:'soldier',speciesId:'human'};
 let g=startSession(createGame({...c,worldRoster:buildWorldRoster(c,'purpose-proof')},low));
 g=beginEncounter(g,'low',low) as typeof g;g.hero.hp=1;
 const draws:number[]=[];
 g=sessionAct(g,'class:fighter:second-wind',undefined,(lo,hi)=>{draws.push(hi);return lo;});
 assert.deepEqual(draws,[10]);assert.equal(g.lastRoll!.purpose,'healing');assert.equal(g.lastRoll!.diceOnly,true);
 assert.deepEqual(g.lastRoll!.dicePurposes,['healing']);assert.equal(g.lastRoll!.total,2);
});
