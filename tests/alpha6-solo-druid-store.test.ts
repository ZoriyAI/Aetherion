import {sealGrid} from '../src/tactical-lock.ts';
import {hydrateSoloGrid} from '../src/solo-grid.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import Database from 'better-sqlite3';
import {openStore} from '../src/store.ts';
import {createBalanceHero,beginEncounter} from '../src/game.ts';
import {ensureClassCombat} from '../src/class-actions.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {startSession,sessionAct,sessionView} from '../src/session.ts';
import type {Config} from '../src/contract.ts';
const low=(min:number)=>min;
for(const spell of ['entangle','moonbeam'] as const)test(`SQLite ${spell}: real store resumes pending, preserves all dice and prevents replay payment/damage`,async()=>{
 mkdirSync('.local/druid6-tests',{recursive:true});const file=mkdtempSync('.local/druid6-tests/replay-')+'/game.sqlite';openStore(file).close();
 const config:Config={locale:'ru-RU',setting:'fantasy',strictDnd2024:true,heroName:'Ива',archetype:'CASTER',classId:'druid',speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:'Лес',lines:'',veils:'',scope:'oneshot'};
 let g=beginEncounter(startSession(createBalanceHero('CASTER',5,low,0,{...config,worldRoster:buildWorldRoster(config,'druid-store')})),'low',low);g.enemy!.hp=g.enemy!.maxHp=200;ensureClassCombat(g);if(spell==='entangle')g=sessionAct(g,'class:equipment:stow-weapon',undefined,low);
 const cid=randomUUID(),pid=randomUUID(),db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');sealGrid(cid,hydrateSoloGrid(g));db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES(?,?,?,?)').run(cid,pid,4,JSON.stringify(g));
 const stored=()=>db.prepare('SELECT state,state_version FROM campaigns WHERE id=?').get(cid) as {state:string;state_version:number};const request=(version:number,action='')=>({type:action?'TURN':'RESUME',campaign_id:cid,player_id:pid,turn_id:randomUUID(),state_version:version,action});
 let store=openStore(file);
 try{
  const res=await store.handle(request(4)),action=res.view.actions.find(a=>a.id.startsWith('class:'+spell+':'))!;assert.ok(action);
  assert.equal((await store.handle(request(4,action.id))).result,'stale');assert.equal(stored().state_version,4);const cast={...request(4,action.id),geometry_digest:res.geometry_digest};const committed=await store.handle(cast);assert.equal(committed.state_version,5);const paid=stored().state,snapshot=JSON.parse(paid),pending=snapshot.classCombat[spell+'Pending'];assert.ok(pending);assert.ok(snapshot.pending);
  store.close();store=openStore(file);const resumed=await store.handle(request(5));assert.deepEqual(resumed.view.actions.map(a=>a.id),['roll']);assert.equal((await store.handle(cast)).result,'duplicate');assert.equal(stored().state,paid);
  const roll=request(5,'roll');assert.equal((await store.handle(roll)).state_version,6);const after=stored().state;assert.equal((await store.handle(roll)).result,'duplicate');assert.equal(stored().state,after);const final=JSON.parse(after);assert.deepEqual(final.pilot.sheet.slots,snapshot.pilot.sheet.slots);assert.equal(final.classCombat.normalActions,0);assert.equal(final.classCombat[spell+'Pending'],undefined);assert.equal(final.enemy.round,snapshot.enemy.round);
  if(spell==='entangle')assert.deepEqual(final.classCombat.entangle.restrained,pending.saves.filter((s:{automaticFailure:boolean;face:number;bonus:number})=>s.automaticFailure||s.face+s.bonus<pending.area.dc).map((s:{target:string})=>s.target));
  else assert.equal(final.enemy.hp,200-(pending.saves[0].success?Math.floor(pending.dice.reduce((n:number,v:number)=>n+v,0)/2):pending.dice.reduce((n:number,v:number)=>n+v,0)));
 }finally{store.close();db.close();}
});
