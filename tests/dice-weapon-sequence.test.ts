import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import Database from 'better-sqlite3';
import {act,beginEncounter,createGame,legalActions,type RNG} from '../src/game.ts';
import {buildCharacter} from '../src/classes.ts';
import {initPilot} from '../src/progression.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {ensureClassCombat,type ClassGame} from '../src/class-actions.ts';
import {startSession} from '../src/session.ts';
import {openStore} from '../src/store.ts';
import {soloFixtureJson} from './fixtures/tactical-state.ts';
import type {Config} from '../src/contract.ts';

const low:RNG=lo=>lo;
const noRoll:RNG=()=>{throw new Error('Unexpected die before its rules stage');};
const restore=(g:ClassGame):ClassGame=>JSON.parse(JSON.stringify(g));
function ordered(...dice:[number,number][]){
 let cursor=0;const seen:[number,number][]=[];
 const rng:RNG=(lo,hi)=>{const next=dice[cursor++];assert.ok(next,`Unexpected d${hi}`);assert.equal(lo,1);assert.equal(hi,next[0]);seen.push(next);return next[1];};
 return {rng,seen,done:()=>assert.equal(cursor,dice.length)};
}
function fixture(attacks=1,locale:Config['locale']='en-US'):ClassGame{
 const config:Config={locale,strictDnd2024:true,setting:'fantasy',heroName:'Weapon dice',archetype:'STRIKER',classId:'fighter',speciesId:'dwarf',backgroundId:'sage',tone:'heroic',worldPrompt:'Open frontier',lines:'',veils:''};
 let g=initPilot(createGame({...config,worldRoster:buildWorldRoster(config,'weapon-sequence')},low)) as ClassGame;
 g.pilot!.sheet=buildCharacter({classId:'fighter',level:attacks===3?11:attacks===2?5:3,origin:{speciesId:'dwarf',backgroundId:'sage'}});
 g.hero.level=g.pilot!.sheet.totalLevel;g.hero.stats={...g.pilot!.sheet.abilities};g.hero.hp=g.hero.maxHp=1000;g.hero.inspiration=false;
 g=beginEncounter(g,'low',low) as ClassGame;g.enemy!.minion=undefined;g.enemy!.zone=0;
 g.enemy!.hp=g.enemy!.maxHp=1000;g.enemy!.ac=10;g.enemy!.bonus=-100;g.enemy!.damageDice={count:1,sides:4,flat:0};g.supportAllies=[];
 g.modifiers={'pilot-chassis':{sourceId:'pilot-chassis',extraAttacks:attacks-1}};g.equipped=[];ensureClassCombat(g);return g;
}
const flat=(g:ClassGame)=>Math.floor((g.hero.stats.str-10)/2);

test('strict weapon pending stores only current d20 and formula; normal hit rolls only actual damage dice',()=>{
 for(const locale of ['en-US','ru-RU'] as const){
  let g=fixture(1,locale);const cast=ordered([20,15]);g=act(g,'attack',undefined,cast.rng) as ClassGame;cast.done();
  assert.equal(g.enemy!.hp,1000);assert.deepEqual(g.pending!.rawFaces,[15]);assert.equal(g.pending!.damage,0);assert.equal(g.pending!.criticalDamage,0);
  assert.equal(g.pending!.secondAttack,undefined);assert.equal(g.pending!.followUp,undefined);assert.deepEqual(g.pending!.weaponSequence,{count:2,sides:6,remaining:0,repeatAdv:0});
  const committed=JSON.stringify(g.pending);g=restore(g);assert.equal(JSON.stringify(g.pending),committed);
  const damage=ordered([6,2],[6,5]);g=act(g,'roll',undefined,damage.rng) as ClassGame;damage.done();
  assert.equal(g.enemy!.hp,1000-7-flat(g));assert.deepEqual(g.lastRoll!.dice,[{sides:6,value:2},{sides:6,value:5}]);
  assert.equal(g.lastRoll!.face,15);assert.equal(g.pending,undefined);assert.equal(g.smiteAttackContinuation,undefined);assert.equal(g.classCombat!.normalActions,0);assert.equal(g.enemy!.round,1);
 }
});

test('a weapon miss consumes no damage die and applies only the actual Graze flat modifier',()=>{
 let g=fixture();g=act(g,'attack',undefined,ordered([20,1]).rng) as ClassGame;
 g=act(restore(g),'roll',undefined,noRoll) as ClassGame;
 assert.equal(g.enemy!.hp,1000-Math.max(0,flat(g)));assert.equal(g.lastRoll!.success,false);assert.equal(g.lastRoll!.dice,undefined);assert.equal(g.pending,undefined);
});

test('a weapon critical rolls twice the damage dice and includes the flat modifier once',()=>{
 let g=fixture();g=act(g,'attack',undefined,ordered([20,20]).rng) as ClassGame;
 const critical=ordered([6,1],[6,2],[6,3],[6,4]);g=act(restore(g),'roll',undefined,critical.rng) as ClassGame;critical.done();
 assert.equal(g.enemy!.hp,1000-10-flat(g));assert.deepEqual(g.lastRoll!.dice,[{sides:6,value:1},{sides:6,value:2},{sides:6,value:3},{sides:6,value:4}]);
});

test('three attacks queue a fresh d20 only after current hit, miss or critical is resolved',()=>{
 let g=fixture(3);g=act(g,'attack',undefined,ordered([20,15]).rng) as ClassGame;
 const second=ordered([6,2],[6,4],[20,1]);g=act(restore(g),'roll',undefined,second.rng) as ClassGame;second.done();
 assert.equal(g.enemy!.hp,1000-6-flat(g));assert.equal(g.lastRoll!.face,15);assert.equal(g.pending!.face,1);assert.equal(g.pending!.damage,0);assert.equal(g.pending!.weaponSequence!.remaining,1);
 assert.equal(g.classCombat!.normalActions,1);assert.deepEqual(legalActions(g).map(a=>a.id),['roll']);
 const third=ordered([20,20]);g=act(restore(g),'roll',undefined,third.rng) as ClassGame;third.done();
 assert.equal(g.enemy!.hp,1000-6-2*flat(g));assert.equal(g.lastRoll!.face,1);assert.equal(g.lastRoll!.dice,undefined);assert.equal(g.pending!.face,20);assert.equal(g.pending!.weaponSequence!.remaining,0);
 const critical=ordered([6,1],[6,2],[6,3],[6,4]);g=act(restore(g),'roll',undefined,critical.rng) as ClassGame;critical.done();
 assert.equal(g.enemy!.hp,1000-16-3*flat(g));assert.equal(g.pending,undefined);assert.equal(g.classCombat!.normalActions,0);assert.equal(g.enemy!.round,1);
});

test('a rerolled critical that becomes a miss produces no discarded damage dice',()=>{
 let g=fixture();g.hero.inspiration=true;g=act(g,'attack',undefined,ordered([20,20]).rng) as ClassGame;
 g=act(restore(g),'reveal-roll',undefined,noRoll) as ClassGame;assert.equal(g.enemy!.hp,1000);
 const reroll=ordered([20,1]);g=act(restore(g),'inspiration-reroll',undefined,reroll.rng) as ClassGame;reroll.done();
 assert.equal(g.hero.inspiration,false);assert.equal(g.lastRoll!.face,1);assert.equal(g.lastRoll!.dice,undefined);assert.equal(g.enemy!.hp,1000-flat(g));
});

test('failed damage generation leaves the source pending and HP unchanged; retry settles each die once',()=>{
 let g=act(fixture(),'attack',undefined,ordered([20,15]).rng) as ClassGame;
 const saved=structuredClone(g);let calls=0;
 assert.throws(()=>act(g,'roll',undefined,(_lo,hi)=>{assert.equal(hi,6);if(++calls===2)throw new Error('Injected RNG failure');return 2;}),/Injected RNG failure/);
 assert.equal(calls,2);assert.deepEqual(g,saved);
 const retry=ordered([6,2],[6,5]);g=act(restore(g),'roll',undefined,retry.rng) as ClassGame;retry.done();
 assert.equal(g.enemy!.hp,1000-7-flat(g));assert.deepEqual(g.lastRoll!.dice,[{sides:6,value:2},{sides:6,value:5}]);assert.equal(g.classCombat!.normalActions,0);
 const settled=structuredClone(g);assert.throws(()=>act(g,'roll',undefined,noRoll),/unavailable/);assert.deepEqual(g,settled);
});

test('SQLite preserves only current attack across reconnect; duplicate and stale turn IDs cannot repeat damage or queue another attack',async()=>{
 const initial=startSession(act(fixture(2),'attack',undefined,ordered([20,15]).rng));
 mkdirSync('.local/alpha4',{recursive:true});const file=mkdtempSync('.local/alpha4/dice-weapon-sequence-')+'/fixture.sqlite';openStore(file).close();
 const cid=randomUUID(),pid=randomUUID(),db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');
 db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES(?,?,1,?)').run(cid,pid,soloFixtureJson(cid,initial));
 const read=()=>JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(cid) as {state:string}).state) as ClassGame;
 const req=(action:string,version:number)=>({type:'TURN',campaign_id:cid,player_id:pid,turn_id:randomUUID(),state_version:version,action});
 let store=openStore(file);
 try{
  const before=read();assert.equal(before.pending!.damage,0);assert.equal(before.pending!.secondAttack,undefined);
  await assert.rejects(()=>store.handle(req('attack',1)),/unavailable/);assert.deepEqual(read(),before);
  const first=req('roll',1);assert.equal((await store.handle(first)).state_version,2);
  const next=read(),faces=next.lastRoll!.dice!;
  assert.equal(faces.length,2);assert.ok(faces.every(d=>d.sides===6));assert.equal(next.enemy!.hp,1000-faces.reduce((n,d)=>n+d.value,0)-flat(next));
  assert.equal(next.pending!.damage,0);assert.equal(next.pending!.criticalDamage,0);assert.equal(next.pending!.secondAttack,undefined);assert.equal(next.pending!.weaponSequence!.remaining,0);
  const hidden=JSON.parse((db.prepare("SELECT server_results_json FROM pending_rolls WHERE campaign_id=? AND status='waiting'").get(cid) as {server_results_json:string}).server_results_json);
  assert.deepEqual(hidden,next.pending!.rawFaces);
  store.close();store=openStore(file);assert.equal((await store.handle({...req('',2),type:'RESUME'})).state_version,2);assert.deepEqual(read(),next);
  assert.equal((await store.handle(first)).result,'duplicate');assert.deepEqual(read(),next);
  assert.equal((await store.handle(req('roll',1))).result,'stale');assert.deepEqual(read(),next);
  const final=req('roll',2);assert.equal((await store.handle(final)).state_version,3);const done=read();
  assert.equal(done.pending,undefined);assert.equal(done.classCombat!.normalActions,0);assert.equal(done.enemy!.round,1);
  assert.equal((await store.handle(final)).result,'duplicate');assert.deepEqual(read(),done);
 }finally{store.close();db.close();}
});
