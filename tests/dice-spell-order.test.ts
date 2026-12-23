import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCharacter,classToArchetype,type ClassId} from '../src/classes.ts';
import {act,createGame,view,type RNG} from '../src/game.ts';
import {initPilot} from '../src/progression.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {ensureClassCombat,resolveClassCombatPending,type ClassActionHost,type ClassGame} from '../src/class-actions.ts';
import type {Config} from '../src/contract.ts';
import {randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync} from 'node:fs';
import Database from 'better-sqlite3';
import {startSession,type Session} from '../src/session.ts';
import {openStore} from '../src/store.ts';
import {soloFixtureJson} from './fixtures/tactical-state.ts';

const low:RNG=min=>min;
const noRoll:RNG=()=>{throw new Error('No new die is allowed at this stage');};
function game(id:ClassId='wizard',level=5,locale:Config['locale']='en-US'):ClassGame{
 const config:Config={strictDnd2024:true,locale,setting:'fantasy',heroName:'Spell order',archetype:classToArchetype(id),classId:id,speciesId:'dwarf',backgroundId:'sage',tone:'heroic',worldPrompt:'Crystal city',lines:'',veils:'',scope:'oneshot'};
 const g=initPilot(createGame({...config,worldRoster:buildWorldRoster(config,'dice-spell-order')},low)) as ClassGame;
 g.pilot!.sheet=buildCharacter({classId:id,level,origin:{speciesId:'dwarf',backgroundId:'sage'}});
 g.hero.level=level;g.hero.stats={...g.pilot!.sheet.abilities};g.hero.maxHp=g.pilot!.sheet.maxHp;g.hero.hp=g.hero.maxHp;g.hero.inspiration=false;
 g.enemy={name:{ru:'Цель',en:'Target'},hp:1000,maxHp:1000,ac:15,bonus:0,damage:1,phase:1,round:1,zone:1,intent:'strike',stunned:0,mark:0,resistance:0,legendary:0,partialControl:0,difficulty:'low',saveDC:10,cr:0,arena:false,controlPenalty:0,totalDPR:1,legendaryDamage:0};
 g.phase='combat';g.pilot!.combatSerial=1;ensureClassCombat(g);
 return ['wizard','warlock','sorcerer','cleric'].includes(id)?act(g,'class:equipment:stow-weapon',undefined,noRoll) as ClassGame:g;
}
function dice(...expected:[number,number][]){
 const seen:[number,number][]=[];
 const rng:RNG=(min,max)=>{assert.equal(min,1);const next=expected[seen.length];assert.ok(next,`Unexpected d${max}`);assert.equal(max,next[0]);assert.ok(next[1]>=min&&next[1]<=max);seen.push(next);return next[1];};
 return {rng,seen,done:()=>assert.equal(seen.length,expected.length)};
}
const restore=(g:ClassGame):ClassGame=>JSON.parse(JSON.stringify(g));

test('strict spell attack commits only its d20; revealing, restoring and declining reroll produce no damage dice',()=>{
 for(const locale of ['en-US','ru-RU'] as const){
  let g=game('wizard',5,locale);g.hero.inspiration=true;
  const cast=dice([20,1]);g=act(g,'class:spell:wizard:fire-bolt',undefined,cast.rng);cast.done();
  assert.equal(g.pending!.damage,0);assert.equal(g.pending!.criticalDamage,0);assert.equal(g.pending!.secondAttack,undefined);
  assert.equal(g.enemy!.hp,1000);assert.deepEqual(g.pending!.rawFaces,[1]);
  const hidden=JSON.parse(JSON.stringify(g.pending)),formula=JSON.parse(JSON.stringify(g.classCombat!.pending));
  g=restore(g);view(g);assert.deepEqual(g.pending,hidden);assert.deepEqual(g.classCombat!.pending,formula);
  g=act(g,'reveal-roll',undefined,noRoll);assert.equal(g.enemy!.hp,1000);g=restore(g);
  g=act(g,'accept-roll',undefined,noRoll);assert.equal(g.enemy!.hp,1000);assert.equal(g.pending,undefined);
  assert.equal(g.lastRoll!.dice,undefined);assert.equal(g.hero.inspiration,true);assert.equal(g.enemy!.round,1);
 }
});

test('a noncritical Fire Bolt rolls only its scaled damage after the hit and preserves each actual die',()=>{
 let g=game();const cast=dice([20,15]);g=act(g,'class:spell:wizard:fire-bolt',undefined,cast.rng);cast.done();
 const hit=dice([10,3],[10,8]);g=act(restore(g),'roll',undefined,hit.rng);hit.done();
 assert.equal(g.enemy!.hp,989);assert.equal(g.lastRoll!.face,15);assert.deepEqual(g.lastRoll!.dice,[{sides:10,value:3},{sides:10,value:8}]);
 assert.equal(g.pending,undefined);assert.equal(g.classCombat!.pending,undefined);assert.equal(g.classCombat!.normalActions,0);
});

test('a critical spell doubles only its damage dice after the final d20 decision',()=>{
 let g=game();g.hero.inspiration=true;
 g=act(g,'class:spell:wizard:fire-bolt',undefined,dice([20,1]).rng);
 g=act(g,'reveal-roll',undefined,noRoll);
 const reroll=dice([20,20],[10,2],[10,4],[10,6],[10,8]);g=act(restore(g),'inspiration-reroll',undefined,reroll.rng);reroll.done();
 assert.equal(g.hero.inspiration,false);assert.equal(g.enemy!.hp,980);assert.equal(g.lastRoll!.face,20);
 assert.deepEqual(g.lastRoll!.dice,[{sides:10,value:2},{sides:10,value:4},{sides:10,value:6},{sides:10,value:8}]);
});

test('rerolling a critical into a miss never rolls the discarded hit damage or expends another spell slot',()=>{
 let g=game('cleric',5);g.hero.inspiration=true;const slots=[...g.pilot!.sheet.slots.standard];
 g=act(g,'class:spell:cleric:guiding-bolt',undefined,dice([20,20]).rng);
 assert.equal(g.pilot!.sheet.slots.standard[0],slots[0]-1);
 const paid=structuredClone(g.pilot!.sheet.slots);g=act(restore(g),'reveal-roll',undefined,noRoll);
 const reroll=dice([20,1]);g=act(restore(g),'inspiration-reroll',undefined,reroll.rng);reroll.done();
 assert.equal(g.enemy!.hp,1000);assert.deepEqual(g.pilot!.sheet.slots,paid);assert.equal(g.lastRoll!.dice,undefined);
 assert.equal(g.classCombat!.guidingBolt,undefined);
});

test('four Eldritch Blast rays resolve sequentially with individual d20s, hit-only damage and no replay after restore',()=>{
 let g=game('warlock',17);const slots=structuredClone(g.pilot!.sheet.slots);
 const first=dice([20,1]);g=act(g,'class:spell:warlock:eldritch-blast',undefined,first.rng);first.done();
 assert.equal(g.pending!.spellRayIndex,0);assert.equal(g.pending!.secondAttack,undefined);assert.equal(g.classCombat!.pending!.extraRolls,undefined);
 const second=dice([20,15]);g=act(restore(g),'roll',undefined,second.rng);second.done();
 assert.equal(g.enemy!.hp,1000);assert.equal(g.lastRoll!.face,1);assert.equal(g.pending!.spellRayIndex,1);
 const stale=structuredClone(g.pending!);
 const third=dice([10,7],[20,20]);g=act(restore(g),'roll',undefined,third.rng);third.done();
 assert.equal(g.enemy!.hp,993);assert.equal(g.lastRoll!.face,15);assert.deepEqual(g.lastRoll!.dice,[{sides:10,value:7}]);assert.equal(g.pending!.spellRayIndex,2);
 const before=structuredClone(g);
 const host:ClassActionHost={damageEnemy:()=>{throw Error('Replay damage');},heal:()=>{},endTurn:()=>{},battleWon:()=>false,victory:()=>{},narrate:()=>{},targetSaveBonus:()=>0};
 assert.throws(()=>resolveClassCombatPending(g,stale,noRoll,host),/already resolved/);assert.deepEqual(g,before);
 const fourth=dice([10,3],[10,9],[20,1]);g=act(restore(g),'roll',undefined,fourth.rng);fourth.done();
 assert.equal(g.enemy!.hp,981);assert.equal(g.lastRoll!.face,20);assert.deepEqual(g.lastRoll!.dice,[{sides:10,value:3},{sides:10,value:9}]);assert.equal(g.pending!.spellRayIndex,3);
 g=act(restore(g),'roll',undefined,noRoll);assert.equal(g.enemy!.hp,981);assert.equal(g.pending,undefined);assert.equal(g.classCombat!.pending,undefined);
 assert.deepEqual(g.pilot!.sheet.slots,slots);assert.equal(g.classCombat!.normalActions,0);assert.equal(g.enemy!.round,1);
});

test('a defeated ray target prompts for the remaining beam without rolling it or paying again',()=>{
 let g=game('warlock',5);g.enemy!.hp=1;
 g.enemy!.minion={...structuredClone(g.enemy!),name:{ru:'Вторая цель',en:'Second target'},hp:100,maxHp:100,adjacentToMain:true};
 g=act(g,'class:spell:warlock:eldritch-blast',undefined,dice([20,15]).rng);
 const hit=dice([10,2]);g=act(g,'roll',undefined,hit.rng);hit.done();
 assert.equal(g.pending,undefined);assert.equal(g.classCombat!.pending!.attackSequence!.awaitingTarget,true);
 assert.deepEqual(view(g).actions.map(a=>a.id),['class:spell-ray:minion','class:spell-ray:decline']);
 const selected=dice([20,15]);g=act(restore(g),'class:spell-ray:minion',undefined,selected.rng);selected.done();
 assert.equal(g.enemy!.minion!.hp,100);assert.equal(g.pending!.spellRayIndex,1);
 const damage=dice([10,4]);g=act(restore(g),'roll',undefined,damage.rng);damage.done();assert.equal(g.enemy!.minion!.hp,96);assert.equal(g.classCombat!.pending,undefined);
});

test('Ice Knife misses before rolling its independent cold burst and target save; no piercing or critical dice',()=>{
 let g=game('druid',3);const cast=dice([20,1]);g=act(g,'class:spell:druid:ice-knife',undefined,cast.rng);cast.done();
 assert.equal(g.classCombat!.pending!.iceBurst,undefined);
 const burst=dice([6,2],[6,5],[20,1]);g=act(restore(g),'roll',undefined,burst.rng);burst.done();
 assert.equal(g.enemy!.hp,993);assert.deepEqual(g.lastRoll!.dice,[{sides:6,value:2},{sides:6,value:5}]);
});

test('True Strike defers weapon and Radiant upgrade dice and adds its ability modifier once on a critical',()=>{
 let g=game('bard',5);g.enemy!.zone=0;
 const modifier=Math.floor((g.pilot!.sheet.abilities.cha-10)/2),cast=dice([20,20]);
 g=act(g,'class:spell:bard:true-strike',undefined,cast.rng);cast.done();
 assert.equal(g.classCombat!.pending!.trueStrikeRadiant,undefined);
 const damage=dice([4,2],[4,3],[6,4],[6,5]);g=act(restore(g),'roll',undefined,damage.rng);damage.done();
 assert.equal(g.enemy!.hp,1000-(14+modifier));
 assert.deepEqual(g.lastRoll!.dice,[{sides:4,value:2},{sides:4,value:3},{sides:6,value:4},{sides:6,value:5}]);
});

test('Eldritch Blast consumes first-attack distraction only once and each next ray can independently reroll',()=>{
 let g=game('warlock',5);g.hero.inspiration=true;
 Object.assign(g.enemy!,{actor:{distracted:true}});
 const cast=dice([20,4],[20,17]);g=act(g,'class:spell:warlock:eldritch-blast',undefined,cast.rng);cast.done();
 assert.deepEqual(g.pending!.rawFaces,[4,17]);
 g=act(g,'reveal-roll',undefined,noRoll);
 const first=dice([10,4],[20,1]);g=act(g,'accept-roll',undefined,first.rng);first.done();
 assert.equal(g.hero.inspiration,true);assert.deepEqual(g.pending!.rawFaces,[1]);
 g=act(restore(g),'reveal-roll',undefined,noRoll);
 const reroll=dice([20,20],[10,2],[10,7]);g=act(restore(g),'inspiration-reroll',undefined,reroll.rng);reroll.done();
 assert.equal(g.enemy!.hp,987);assert.equal(g.hero.inspiration,false);assert.equal(g.pending,undefined);
});

test('declining remaining Eldritch Blast rays after a target falls does not roll or spend resources',()=>{
 let g=game('warlock',5);g.enemy!.hp=1;
 g.enemy!.minion={...structuredClone(g.enemy!),name:{ru:'Вторая цель',en:'Second target'},hp:100,maxHp:100,adjacentToMain:true};
 g=act(g,'class:spell:warlock:eldritch-blast',undefined,dice([20,15]).rng);
 g=act(g,'roll',undefined,dice([10,2]).rng);
 const slots=structuredClone(g.pilot!.sheet.slots);
 g=act(restore(g),'class:spell-ray:decline',undefined,noRoll);
 assert.equal(g.pending,undefined);assert.equal(g.classCombat!.pending,undefined);assert.equal(g.enemy!.minion!.hp,100);
 assert.deepEqual(g.pilot!.sheet.slots,slots);assert.equal(g.classCombat!.normalActions,0);assert.equal(g.enemy!.round,1);
});

test('SQLite reconnect preserves the current ray and replayed turn IDs never advance rays or spend a spell slot twice',async()=>{
 for(const [classId,spellId] of [['warlock','eldritch-blast'],['cleric','guiding-bolt']] as const){
 const initial=startSession(game(classId,5));initial.enemy!.hp=initial.enemy!.maxHp=10000;
 mkdirSync('.local/alpha4',{recursive:true});const file=mkdtempSync('.local/alpha4/dice-spell-order-')+'/fixture.sqlite';
 openStore(file).close();
 const cid=randomUUID(),pid=randomUUID(),db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');
 db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES(?,?,1,?)').run(cid,pid,soloFixtureJson(cid,initial));
 const read=()=>JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(cid) as {state:string}).state) as Session;
 const req=(action:string,version:number)=>({type:'TURN',campaign_id:cid,player_id:pid,turn_id:randomUUID(),state_version:version,action});
 let store=openStore(file);
 try{
  const before=read(),cast=req(`class:spell:${classId}:${spellId}`,1);
  assert.equal((await store.handle(cast)).state_version,2);
  const hidden=read();assert.equal(hidden.pending!.spellRayIndex,0);assert.equal(hidden.pending!.damage,0);assert.equal(hidden.pending!.criticalDamage,0);
  if(classId==='cleric')assert.equal(hidden.pilot!.sheet.slots.standard[0],before.pilot!.sheet.slots.standard[0]-1);
  else assert.deepEqual(hidden.pilot!.sheet.slots,before.pilot!.sheet.slots);
  assert.equal(hidden.classCombat!.normalActions,0);
  store.close();store=openStore(file);
  const resumed=await store.handle({...req('',2),type:'RESUME'});assert.equal(resumed.state_version,2);assert.deepEqual(read().pending,hidden.pending);
  assert.equal((await store.handle(cast)).result,'duplicate');assert.deepEqual(read(),hidden);
  const reveal=req('roll',2);assert.equal((await store.handle(reveal)).state_version,3);
  const next=read();
  if(classId==='warlock'){assert.equal(next.pending!.spellRayIndex,1);assert.equal(next.pending!.damage,0);assert.equal(next.pending!.criticalDamage,0);}
  else {assert.equal(next.pending,undefined);assert.equal(next.classCombat!.pending,undefined);}
  assert.deepEqual(next.pilot!.sheet.slots,hidden.pilot!.sheet.slots);
  const firstDamage=structuredClone(next.lastRoll);
  store.close();store=openStore(file);
  await store.handle({...req('',3),type:'RESUME'});assert.deepEqual(read(),next);
  assert.equal((await store.handle(reveal)).result,'duplicate');assert.deepEqual(read(),next);assert.deepEqual(read().lastRoll,firstDamage);
  if(classId==='warlock'){
   const final=req('roll',3);assert.equal((await store.handle(final)).state_version,4);const done=read();
   assert.equal(done.pending,undefined);assert.equal(done.classCombat!.pending,undefined);assert.deepEqual(done.pilot!.sheet.slots,before.pilot!.sheet.slots);
   assert.equal((await store.handle(final)).result,'duplicate');assert.deepEqual(read(),done);
  }
 }finally{store.close();db.close();}
 }
});
