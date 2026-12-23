import test from 'node:test';
import assert from 'node:assert/strict';
import {act,createGame,legalActions,view,type Game} from '../src/game.ts';
import {startSession,sessionAct} from '../src/session.ts';
import {bladeTrap} from '../src/solo-traps.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {enterMarket} from '../src/society.ts';
import {openStore} from '../src/store.ts';
import {soloFixtureJson} from './fixtures/tactical-state.ts';
import {randomUUID} from 'node:crypto';
import {mkdtempSync} from 'node:fs';
import Database from 'better-sqlite3';
import type {Config} from '../src/contract.ts';

const high=(_lo:number,hi:number)=>hi,low=(lo:number)=>lo;
const noRoll=()=>{throw new Error('Unexpected die');};
const config:Config={heroName:'Alia',locale:'en-US',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',archetype:'SPECIALIST',strictDnd2024:true};
const ids=(g:Game)=>legalActions(g).map(a=>a.id);
function fixture(locale:Config['locale']='en-US'){
 const g=createGame({...config,locale},low);
 const poi=g.pois.find(p=>p.id==='harbor:cache')!;
 poi.state='noticed';poi.bladeTrap={...bladeTrap(poi,1)!,detected:false};
 g.hero.hp=g.hero.maxHp=50;
 return g;
}
const cache=(g:Game)=>g.pois.find(p=>p.id==='harbor:cache')!;
const search='trap-search:harbor:cache',disarm='trap-disarm:harbor:cache',open='poi:harbor:cache';
function rogue(){const c:Config={...config,classId:'rogue',backgroundId:'criminal',speciesId:'human'};return startSession(createGame({...c,worldRoster:buildWorldRoster(c,'trap-proof')},low));}

for(const locale of ['ru-RU','en-US'] as const){
 test(locale+' active Search detects a blade without opening, damage, XP or loot',()=>{
  const g=fixture(locale),potions=g.inventory.potion,xp=g.xp;
  const pending=act(g,search,undefined,high);
  assert.equal(pending.pending!.dc,14);assert.equal(pending.pending!.kind,search);
  assert.equal(pending.pending!.damage,0);assert.equal(cache(pending).bladeTrap!.detected,false);
  const result=act(pending,'roll',undefined,noRoll);
  assert.equal(cache(result).bladeTrap!.detected,true);assert.equal(cache(result).bladeTrap!.armed,true);
  assert.equal(result.inventory.potion,potions);assert.equal(result.xp,xp);assert.equal(result.hero.hp,50);
  assert.ok(!ids(result).includes(search));assert.ok(!ids(result).includes(disarm));
  assert.match(result.gm,locale==='ru-RU'?/обнаружили.*лезвие/:/discover an armed blade/);
 });
 test(locale+' failed Search is not evidence of safety and is retryable',()=>{
  let g=fixture(locale);g.hero.stats.wis=1;
  g=act(act(g,search,undefined,low),'roll',undefined,noRoll);
  assert.equal(cache(g).bladeTrap!.detected,false);assert.equal(cache(g).bladeTrap!.armed,true);
  assert.ok(ids(g).includes(search));assert.match(g.gm,locale==='ru-RU'?/не подтверждает безопасность/:/does not establish/);
 });
 test(locale+' opening an armed cache commits a Dex save and successful save draws no damage',()=>{
  const g=fixture(locale),potions=g.inventory.potion;
  const pending=act(g,open,undefined,high);
  assert.equal(pending.pending!.kind,'trap-save:harbor:cache');assert.equal(pending.pending!.damage,0);
  assert.equal(view(pending).pendingRoll!.test,'save');assert.equal(cache(pending).bladeTrap!.armed,false);
  assert.equal(pending.inventory.potion,potions);assert.equal(pending.hero.hp,50);
  const restored=JSON.parse(JSON.stringify(pending)) as Game;
  const result=act(restored,'roll',undefined,noRoll);
  assert.equal(result.lastRoll!.test,'save');assert.equal(result.lastRoll!.saveSucceeded,true);
  assert.equal(result.hero.hp,50);assert.equal(result.inventory.potion,potions);assert.equal(cache(result).state,'noticed');
  assert.match(result.gm,locale==='ru-RU'?/уклонились/:/avoid the blade/);
 });
}
test('failed trap save rolls only tier damage after acceptance, with typed HP effects and one collection',()=>{
 const g=fixture(),potions=g.inventory.potion,xp=g.xp,draws:number[]=[];
 const pending=act(g,open,undefined,low);
 const shown=act(pending,'reveal-roll',undefined,noRoll);
 assert.equal(shown.hero.hp,50);assert.equal(shown.inventory.potion,potions);
 let result=act(shown,'accept-roll',undefined,(lo,hi)=>{draws.push(hi);return hi;});
 assert.deepEqual(draws,[10]);assert.equal(result.hero.hp,40);
 assert.deepEqual(result.lastRoll!.dice,[{sides:10,value:10}]);assert.equal(result.lastRoll!.saveSucceeded,false);
 assert.equal(cache(result).bladeTrap!.armed,false);assert.equal(result.xp,xp);
 result=act(JSON.parse(JSON.stringify(result)),open,undefined,noRoll);
 assert.equal(cache(result).state,'resolved');assert.equal(result.inventory.potion,potions+1);assert.equal(result.xp,xp+30);
 assert.ok(!ids(result).includes(open));assert.throws(()=>act(result,open,undefined,noRoll),/unavailable/);
});
test('successful Inspiration reroll applies only to the pending save; no damage was pre-rolled',()=>{
 const g=fixture();g.hero.inspiration=true;
 let result=act(act(g,open,undefined,low),'reveal-roll',undefined,noRoll);
 result=act(result,'inspiration-reroll',undefined,(lo,hi)=>{assert.equal(hi,20);return hi;});
 assert.equal(result.hero.inspiration,false);assert.equal(result.hero.hp,50);assert.deepEqual(result.lastRoll!.dice,[]);
});
test('disarm requires actual held tools; failure keeps armed, success keeps loot uncollected',()=>{
 let g=fixture();cache(g).bladeTrap!.detected=true;
 assert.ok(!ids(g).includes(disarm));assert.throws(()=>act(g,disarm,undefined,noRoll),/unavailable/);
 g.inventory['thieves-tools']=1;const potions=g.inventory.potion,xp=g.xp;
 g.hero.stats.dex=1;
 g=act(act(g,disarm,undefined,low),'roll',undefined,noRoll);
 assert.equal(cache(g).bladeTrap!.armed,true);assert.ok(ids(g).includes(disarm));assert.equal(g.hero.hp,50);
 g.hero.stats.dex=20;
 g=act(act(g,disarm,undefined,high),'roll',undefined,noRoll);
 assert.equal(cache(g).bladeTrap!.armed,false);assert.equal(g.inventory.potion,potions);assert.equal(g.xp,xp);
 assert.ok(!ids(g).includes(disarm));assert.ok(ids(g).includes(open));
});
test('tool and skill proficiency grant Advantage and PB once; proficiency does not grant possession',()=>{
 const g=rogue();
 cache(g).state='noticed';cache(g).bladeTrap!.detected=true;
 assert.ok(!ids(g).includes(disarm));g.inventory['thieves-tools']=1;
 const pending=sessionAct(g,disarm,undefined,high);
 assert.equal(pending.pending!.advantage,1);assert.equal(pending.pending!.rawFaces!.length,2);
 // Actual character skill Expertise wins, and tool proficiency is not stacked.
 const dex=Math.floor((g.hero.stats.dex-10)/2),pb=g.pilot!.sheet.proficiencyBonus;
 const expertise=g.hero.expertiseSkills?.includes('sleightOfHand');
 assert.equal(pending.pending!.bonus,dex+pb*(expertise?2:1));
});
test('dim light hinders active trap Search; Poisoned cancels tool/skill Advantage',()=>{
 const g=fixture();g.graph.find(n=>n.id===g.node)!.lighting='dim';
 assert.equal(act(g,search,undefined,high).pending!.advantage,-1);
 g.graph.find(n=>n.id===g.node)!.lighting='darkness';assert.ok(!ids(g).includes(search));
 const r=rogue();
 cache(r).state='noticed';cache(r).bladeTrap!.detected=true;r.inventory['thieves-tools']=1;r.hero.conditions=['Poisoned'];
 assert.equal(sessionAct(r,disarm,undefined,high).pending!.advantage,0);
});
test('passive Perception can notice the cache without discovering its blade, and can discover both',()=>{
 const g=fixture();g.node='market';g.hero.stats.wis=10;g.hero.skillProficiencies=['perception'];
 cache(g).state='hidden';cache(g).bladeTrap!.detected=false;
 let result=act(g,'travel:harbor',undefined,noRoll);
 assert.equal(cache(result).state,'noticed');assert.equal(cache(result).bladeTrap!.detected,false);
 result.node='market';result.hero.stats.wis=20;
 result=act(result,'travel:harbor',undefined,noRoll);
 assert.equal(cache(result).bladeTrap!.detected,true);assert.equal(cache(result).bladeTrap!.armed,true);
});
test('general Search respects trap DC and uses Perception rather than the higher Investigation bonus',()=>{
 const g=fixture();g.hero.stats.wis=1;g.hero.stats.int=20;g.hero.skillProficiencies=['investigation'];
 const pending=act(g,'search',undefined,low);
 assert.equal(pending.pending!.bonus,-5);
 const result=act(pending,'roll',undefined,noRoll);
 assert.equal(cache(result).bladeTrap!.detected,false);
});
test('trap damage reuses temporary HP and resistance pipeline and reaches death state truthfully',()=>{
 let g=fixture();g.tempHP=3;g.buffs.resistance=1;
 g=act(act(g,open,undefined,low),'roll',undefined,high);
 assert.equal(g.tempHP,0);assert.equal(g.hero.hp,48);
 let down=fixture();down.hero.hp=1;down.hero.maxHp=20;
 down=act(act(down,open,undefined,low),'roll',undefined,high);
 assert.equal(down.hero.hp,0);assert.equal(down.phase,'death');assert.match(down.gm,/unconscious/);
 assert.equal(down.inventory.potion,2);assert.ok(!ids(down).includes(open));
});
test('trap tier stays with the persisted scene and does not change when hero level changes',()=>{
 const g=fixture();g.hero.level=8;
 const result=act(act(g,open,undefined,low),'roll',undefined,high);
 assert.deepEqual(result.lastRoll!.dice,[{sides:10,value:10}]);
});
test('trap damage opens a separate Concentration save, keeps its committed result across reload, and consumes no future dice',()=>{
 let g=fixture();g.role.concentration='shield-of-faith';g.role.concentrationRounds=100;
 const pending=act(g,open,undefined,low),draws:number[]=[];
 g=act(pending,'roll',undefined,(lo,hi)=>{draws.push(hi);return lo;});
 assert.deepEqual(draws,[10,20]);assert.equal(g.hero.hp,49);
 assert.equal(g.pending!.kind,'trap-concentration:harbor:cache');assert.equal(g.pending!.dc,10);
 assert.equal(g.pending!.damage,0);assert.equal(g.role.concentration,'shield-of-faith');
 g=act(JSON.parse(JSON.stringify(g)),'roll',undefined,noRoll);
 assert.equal(g.lastRoll!.test,'save');assert.equal(g.lastRoll!.saveSucceeded,false);
 assert.equal(g.role.concentration,null);assert.match(g.gm,/Concentration breaks/);
});
test('trap damage at zero HP ends Concentration without an impossible Concentration roll',()=>{
 let g=fixture();g.hero.hp=1;g.role.concentration='shield-of-faith';g.role.concentrationRounds=100;
 const draws:number[]=[];
 g=act(act(g,open,undefined,low),'roll',undefined,(lo,hi)=>{draws.push(hi);return hi;});
 assert.deepEqual(draws,[10]);assert.equal(g.phase,'death');assert.equal(g.pending,undefined);assert.equal(g.role.concentration,null);
});
test('campaign market tools are real possession without granting tools from proficiency',()=>{
 const g=rogue();cache(g).state='noticed';cache(g).bladeTrap!.detected=true;
 assert.ok(!ids(g).includes(disarm));
 enterMarket(g,()=>4);g.society!.market={held:{'thieves-tools':1},stock:{}};
 assert.ok(ids(g).includes(disarm));assert.equal(sessionAct(g,disarm,undefined,high).pending!.dc,15);
});
test('legacy cache remains on the established non-strict path',()=>{
 const g=createGame({...config,strictDnd2024:false},low);cache(g).state='noticed';
 assert.ok(!ids(g).includes(search));
 const p=act(g,open,undefined,high);assert.equal(p.pending!.kind,open);
});
for(const locale of ['ru-RU','en-US'] as const)test(locale+' SQLite API persists hidden trap dice, survives restart and deduplicates damage and collection',async()=>{
 const directory=mkdtempSync('/tmp/aetherion-w2-traps-'),file=directory+'/campaigns.sqlite';
 let store=openStore(file);
 const db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');
 const cid=randomUUID(),pid=randomUUID(),initial=fixture(locale);
 db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES(?,?,1,?)').run(cid,pid,soloFixtureJson(cid,initial));
 const read=()=>JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(cid) as {state:string}).state) as Game;
 const req=(action:string,version:number)=>({type:'TURN',campaign_id:cid,player_id:pid,turn_id:randomUUID(),state_version:version,action});
 try{
  const opened=await store.handle(req(open,1));assert.equal(opened.state_version,2);
  const waiting=read();assert.equal(waiting.pending!.kind,'trap-save:harbor:cache');assert.equal(waiting.hero.hp,50);
  assert.equal(waiting.inventory.potion,initial.inventory.potion);assert.equal(waiting.pending!.damage,0);
  const hidden:number[]=JSON.parse((db.prepare("SELECT server_results_json FROM pending_rolls WHERE campaign_id=? AND status='waiting'").get(cid) as {server_results_json:string}).server_results_json);
  assert.ok(Array.isArray(hidden));
  assert.deepEqual(hidden,waiting.pending!.rawFaces);assert.ok(hidden.every((n:number)=>n>=1&&n<=20));
  store.close();store=openStore(file);
  const resumed=await store.handle({...req('',2),type:'RESUME'});assert.deepEqual(resumed.view.pendingRoll,opened.view.pendingRoll);
  assert.deepEqual(read(),waiting);
  const roll=req('roll',2),rolled=await store.handle(roll),settled=read();
  assert.equal(rolled.state_version,3);assert.equal(settled.pending,undefined);assert.equal(cache(settled).bladeTrap!.armed,false);
  const damage=settled.lastRoll!.dice!.reduce((sum,die)=>{assert.equal(die.sides,10);assert.ok(die.value>=1&&die.value<=10);return sum+die.value;},0);
  assert.equal(settled.hero.hp,50-damage);assert.equal(settled.inventory.potion,initial.inventory.potion);
  assert.equal((await store.handle(roll)).result,'duplicate');assert.deepEqual(read(),settled);
  assert.equal((await store.handle(req('roll',2))).result,'stale');assert.deepEqual(read(),settled);
  const take=req(open,3);await store.handle(take);const collected=read();
  assert.equal(cache(collected).state,'resolved');assert.equal(collected.inventory.potion,initial.inventory.potion+1);
  assert.equal((await store.handle(take)).result,'duplicate');assert.deepEqual(read(),collected);
  console.info('Retained trap SQLite proof: '+directory);
 }finally{store.close();db.close();}
});
