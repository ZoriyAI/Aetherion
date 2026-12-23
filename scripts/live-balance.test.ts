import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runTrial, wilson95, seededRng, STABILIZED_SOLO_DEFEAT_REASON } from './live-balance.ts';
import { createBalanceEncounter, legalActions, act } from '../src/game.ts';
import type { Game, RNG } from '../src/game.ts';
const real={create:(rng:RNG)=>createBalanceEncounter('STRIKER',1,'boss',rng),actions:legalActions,act:(g:Game,id:string,rng:RNG)=>act(g,id,undefined,rng)};
test('reference recommender remains byte-equivalent to fa3ec3e except declaration adapter',()=>{
 const script=readFileSync(new URL('./live-balance.ts',import.meta.url),'utf8');
 const body=script.slice(script.indexOf('function referenceRecommendation('),script.indexOf('\nexport function wilson95')).trim().replace('function referenceRecommendation(g:Game,available:Action[])','export function recommendBattleAction(g:Game,available:Action[]=actions(g))');
 assert.equal(createHash('sha256').update(body).digest('hex'),'1a03f4c22ed28685c3ea809bd1641ce50d94b93e3ea6a2632bd051f17a815235');
});
test('Wilson interval uses full denominator and handles zero observations',()=>{
 assert.equal(wilson95(0,0),null);
 const [lo,hi]=wilson95(100,200)!;assert.ok(Math.abs(lo-.4313609)<1e-6);assert.ok(Math.abs(hi-.5686391)<1e-6);
 assert.ok(wilson95(0,200)![1]>.018);assert.ok(wilson95(200,200)![0]<.982);
 assert.throws(()=>wilson95(201,200));
});
test('real initializer and turns share deterministic seed including initial initiative',()=>{
 const first=runTrial(real,20261222,'reference',300),second=runTrial(real,20261222,'reference',300);
 assert.deepEqual(first,second);assert.ok(first.initializationDraws>=2);assert.ok(first.totalDraws>=first.initializationDraws);assert.notEqual(first.status,'error');
});
test('no recommendation, timeout, diversion, constructor error remain distinct outcomes',()=>{
 assert.equal(runTrial({...real,actions:()=>[]},42,'reference',300).status,'no-result');
 assert.equal(runTrial({...real,act:g=>g},42,'reference',1).status,'timeout');
 assert.equal(runTrial({...real,act:g=>({...g,enemy:undefined,flags:[],phase:'explore'})},42,'reference',300).status,'diversion');
 assert.equal(runTrial({...real,create:()=>{throw new Error('constructor failed');}},42,'reference',300).status,'error');
 assert.equal(runTrial({...real,act:g=>({...g,enemy:undefined,flags:['boss'],hero:{...g.hero,hp:1}})},42,'reference',300).status,'won');
 assert.equal(runTrial({...real,act:g=>({...g,phase:'epilogue',flags:[]})},42,'reference',300).status,'lost');
});
test('seeded generator stays inside die bounds',()=>{
 const rng=seededRng(7);for(let n=0;n<100;n++){const result=rng(1,20);assert.ok(Number.isInteger(result)&&result>=1&&result<=20);}
});

test('reference-legal only repairs the unavailable downed potion and records the choice',()=>{
 const death={...real,create:(rng:RNG)=>{const g=real.create(rng);g.phase='death';g.hero.hp=0;g.inventory.potion=1;return g;},actions:()=>[{id:'death-save',label:'Death save',kind:'danger' as const}],act:(g:Game)=>g};
 const pinned=runTrial(death,42,'reference',1),compatible=runTrial(death,42,'reference-legal',1);
 assert.equal(pinned.status,'no-result');assert.equal(pinned.legalDeathFallbacks,0);
 assert.equal(compatible.actions['death-save'],1);assert.equal(compatible.legalDeathFallbacks,1);assert.equal(compatible.status,'timeout');
});

test('REG-04 stable0HP hostile is lost with exact owner reason at initialization and action limit',()=>{
 const stable=(g:Game)=>({...g,stable:true,hero:{...g.hero,hp:0}});
 const atStart={...real,create:(rng:RNG)=>stable(real.create(rng))};
 const atLimit={...real,act:stable};
 for(const adapter of [atStart,atLimit])for(const limit of [1,2]){const result=runTrial(adapter,20261223,'live',limit);assert.equal(result.status,'lost');assert.equal(result.reason,STABILIZED_SOLO_DEFEAT_REASON);assert.equal(result.stabilizedDefeat,true);}
 const replay=runTrial(atStart,20261223,'live',50,'legacy-diversion');assert.equal(replay.status,'diversion');assert.equal(replay.stabilizedDefeat,false);
 const corrected=runTrial(atStart,20261223,'live',50);assert.deepEqual(replay.initialState,corrected.initialState);assert.equal(replay.traceHash,corrected.traceHash);
});
