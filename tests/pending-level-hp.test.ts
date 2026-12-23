import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {act,artifactStrike,beginEncounter,createGame,legalActions,levelHitPointsRequired,milestone,recommendBattleAction,requestNPC,type RNG} from '../src/game.ts';
import {startSession,sessionAct,sessionView,type Session} from '../src/session.ts';
import {pilotActions} from '../src/progression.ts';
import {openStore} from '../src/store.ts';
import {soloFixtureJson} from './fixtures/tactical-state.ts';
import type {Config} from '../src/contract.ts';

const cfg:Config={heroName:'Level choice',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',locale:'en-US',archetype:'STRIKER',classId:'fighter',speciesId:'elf',backgroundId:'guard',originBonuses:{str:2,wis:1},strictDnd2024:true};
const high:RNG=(_lo,hi)=>hi;
const noRoll:RNG=()=>{throw new Error('An unchosen HP method cannot consume RNG');};
const fresh=()=>startSession(createGame(cfg));
const ids=(g:Session)=>sessionView(g).actions.map(a=>a.id);

test('natural exploration level-up requires explicit HP before more world actions and XP',()=>{
 let g=fresh();
 const initial=g.hero.maxHp;
 g=sessionAct(g,'search',undefined,high);
 g=sessionAct(g,'roll',undefined,high);
 assert.ok(g.milestones.includes('courier'),'the normal successful search earns the courier milestone');
 assert.equal(g.hero.level,2);assert.equal(g.hero.maxHp,initial);
 assert.deepEqual(ids(g),['pilot:hp:fighter:2:roll','pilot:hp:fighter:2:fixed']);
 assert.match(sessionView(g).objective,/Finish leveling up/);
 assert.equal(sessionView(g).rules?.actionAvailable,false);
 const saved=JSON.stringify(g);
 for(const id of ['search','short-rest','long-rest','fight','explore:north','object:break','arc:brother-force','ritual:book:detect-magic','pilot:plan:wizard'])assert.throws(()=>sessionAct(g,id,undefined,noRoll),/Choose level-up Hit Points/);
 assert.throws(()=>sessionAct(g,'say','I explore the next district',noRoll),/Choose level-up Hit Points/);
 assert.throws(()=>act(g,'search',undefined,noRoll),/Choose level-up Hit Points/);
 assert.throws(()=>beginEncounter(g,'low',noRoll),/Choose level-up Hit Points/);
 assert.throws(()=>requestNPC(g,'any','help',noRoll),/Choose level-up Hit Points/);
 assert.equal(JSON.stringify(g),saved);
 assert.equal(recommendBattleAction(g,sessionView(g).actions),undefined,'automation cannot choose the player’s HP method');
 g=sessionAct(g,'say',sessionView(g).actions.find(a=>a.id.endsWith(':fixed'))!.label,noRoll);
 assert.ok(g.hero.maxHp>initial);assert.equal(levelHitPointsRequired(g),false);
 assert.ok(ids(g).some(id=>!id.startsWith('pilot:hp:')));
});

test('read-only old-save level gaps expose all missing choices immediately in either locale',()=>{
 for(const locale of ['ru-RU','en-US'] as const){
  let g=fresh();g.config.locale=locale;milestone(g,'legacy-gap',250);
  assert.equal(g.pilot!.sheet.totalLevel,1);assert.equal(g.hero.level,3);
  const original=JSON.stringify(g),v=sessionView(g);
  assert.equal(JSON.stringify(g),original,'view must not rewrite the stored snapshot');
  assert.equal(v.sheet!.totalLevel,3);
  assert.deepEqual(v.actions.map(a=>a.id),['pilot:hp:fighter:2:roll','pilot:hp:fighter:2:fixed','pilot:hp:fighter:3:roll','pilot:hp:fighter:3:fixed']);
  assert.match(v.objective,locale==='ru-RU'?/Завершите повышение уровня/:/Finish leveling up/);
  assert.deepEqual(legalActions(g),[]);assert.equal(pilotActions(g).length,4);
  const selected=v.actions.find(a=>a.id==='pilot:hp:fighter:2:fixed')!;
  g=sessionAct(g,'say',selected.label,noRoll);
  assert.deepEqual(ids(g),['pilot:hp:fighter:3:roll','pilot:hp:fighter:3:fixed']);
  assert.throws(()=>sessionAct(g,'search',undefined,noRoll),/Choose level-up Hit Points/);
  let calls=0;
  g=sessionAct(g,'pilot:hp:fighter:3:roll',undefined,(lo,hi)=>{calls++;assert.deepEqual([lo,hi],[1,10]);return 1;});
  assert.equal(calls,1);assert.equal(levelHitPointsRequired(g),false);
  assert.throws(()=>sessionAct(g,'pilot:hp:fighter:3:roll',undefined,noRoll),/unavailable/);
 }
});

test('active combat old saves settle HP without spending a turn, including after a committed reaction',()=>{
 let g=beginEncounter(fresh(),'low',lo=>lo) as Session;
 const hp=g.hero.hp;
 milestone(g,'legacy-combat',100);
 g.shieldWindow={after:'hero-boundary',guard:false,controlled:false,stage:'reduce',amount:1,type:'physical',name:'Committed hit',ranged:false};
 assert.equal(levelHitPointsRequired(g),false);assert.ok(ids(g).includes('reaction:take-hit'));
 assert.equal(ids(g).some(id=>id.startsWith('pilot:hp:')),false);
 assert.throws(()=>sessionAct(g,'pilot:hp:fighter:2:fixed',undefined,noRoll),/unavailable/);
 g=sessionAct(g,'reaction:take-hit',undefined,lo=>lo);
 assert.equal(g.hero.hp,hp-1);assert.equal(g.shieldWindow,undefined);
 assert.deepEqual(ids(g),['pilot:hp:fighter:2:roll','pilot:hp:fighter:2:fixed']);
 assert.throws(()=>act(g,'attack',undefined,noRoll),/Choose level-up Hit Points/);
 assert.throws(()=>artifactStrike(g,{damage:1,type:'force'},noRoll),/Choose level-up Hit Points/);
 const damage=g.hero.maxHp-g.hero.hp,enemy=JSON.stringify(g.enemy),round=g.enemy!.round,minutes=g.minutes;
 g=sessionAct(g,'pilot:hp:fighter:2:fixed',undefined,noRoll);
 assert.equal(g.enemy!.round,round);assert.equal(g.minutes,minutes);assert.equal(JSON.stringify(g.enemy),enemy);
 assert.equal(g.hero.maxHp-g.hero.hp,damage);assert.ok(ids(g).includes('attack'));
});

test('SQLite RESUME, failed gameplay, explicit HP TURN, reopen and replay preserve pending old saves',async()=>{
 for(const locale of ['ru-RU','en-US'] as const){
  const g=fresh();g.config.locale=locale;milestone(g,'persisted-gap',100);
  const dir=mkdtempSync(join(tmpdir(),'aetherion-pending-hp-')),file=join(dir,'campaign.sqlite'),campaign_id=randomUUID(),player_id=randomUUID();
  let store=openStore(file);const db=new DatabaseSync(file);db.exec('PRAGMA journal_mode=PERSIST; PRAGMA temp_store=MEMORY');
  db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES(?,?,?,?)').run(campaign_id,player_id,g.version,soloFixtureJson(campaign_id,g));
  const req={campaign_id,player_id,type:'RESUME',state_version:g.version,turn_id:randomUUID(),action:''};
  try{
   const resume=await store.handle(req);
   assert.equal(resume.view.actions.length,2);assert.ok(resume.view.actions.every(a=>a.id.startsWith('pilot:hp:')));
   const snapshot=db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign_id)!.state;
   await assert.rejects(store.handle({...req,type:'TURN',turn_id:randomUUID(),action:'search'}),/unavailable/);
   assert.equal(db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign_id)!.state,snapshot);
   const turn={...req,type:'TURN',turn_id:randomUUID(),action:'say',text:resume.view.actions.find(a=>a.id.endsWith(':fixed'))!.label};
   const selected=await store.handle(turn);assert.ok(selected.view.hero.maxHp>g.hero.maxHp);
   const settled=db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign_id)!.state;
   store.close();store=openStore(file);
   assert.equal((await store.handle(turn)).result,'duplicate');
   assert.equal(db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign_id)!.state,settled);
   const reopened=await store.handle({...req,state_version:selected.state_version,turn_id:randomUUID()});
   assert.equal(reopened.view.hero.maxHp,selected.view.hero.maxHp);assert.equal(reopened.view.actions.some(a=>a.id.startsWith('pilot:hp:')),false);
  }finally{db.close();store.close();}
 }
});
