import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import Database from 'better-sqlite3';
import {openStore} from '../src/store.ts';
import type {Scene} from '../src/table-scene.ts';
import type {MasterySession} from '../src/party-mastery.ts';
import type {Config} from '../src/contract.ts';
import {partyCombatView} from '../src/party-combat.ts';
const config:Config={locale:'en-US',setting:'fantasy',strictDnd2024:true,heroName:'',archetype:'STRIKER',tone:'heroic',worldPrompt:'A frontier town',lines:'',veils:''};
for(const mode of ['shared_device','multi_device'] as const)for(const locale of ['ru-RU','en-US'] as const)test(`real table mastery ${mode} ${locale}: explicit training, retained resume/dedupe and actual combat attack`,async()=>{
 const dir=resolve('.local/party-mastery',randomUUID());mkdirSync(dir,{recursive:true});const file=resolve(dir,'table.sqlite');
 let store=openStore(file),version=0;const campaign=randomUUID(),players:string[]=[randomUUID(),randomUUID()],tokens:string[]=[];
 type Packet=Parameters<typeof store.table.handle>[0];
 const packet=(type:string,seat=0,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat],seat_token:mode==='shared_device'?tokens[0]:tokens[seat],turn_id:randomUUID(),state_version:version,...(mode==='shared_device'&&type!=='SEAT_RESUME'?{seat_index:seat+1 as 1|2}:{}),...extra});
 const send=async(type:string,seat=0,extra:Partial<Packet>={})=>{const result=await store.table.handle(packet(type,seat,extra));version=store.table.project(campaign,players[0]).state_version;return result};
 const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene}finally{db.close()}};
 const created=await store.table.create(packet('SESSION_CREATE',0,{offline:true,player_count:2,table_mode:mode,config:{...config,locale,startLevel:3}}));tokens[0]=created.seat_token;
 if(mode==='multi_device')tokens[1]=(await send('SEAT_JOIN',1,{invite_code:created.invite_code,locale})).seat_token!;
 else players[1]=store.table.project(campaign,players[0]).seats[1].player_id;
 const act=async(action:string,seat:number)=>{
  const request=packet('TABLE_ACTION',seat,{action});await store.table.handle(request);version=store.table.project(campaign,players[0]).state_version;
  const s=read(),pending=s.shared?.plans.find(p=>p.seat===seat+1);
  if(pending){const commit=packet('STAKE_CONFIRM',seat,{proposal_id:pending.id,accept:true});await store.table.handle(commit);version=store.table.project(campaign,players[0]).state_version;return commit}
  return request;
 };
 try{
  for(let seat=0;seat<2;seat++)await send('SEAT_READY',seat,{hero:{heroName:seat?'South':'North',playerRealName:'QA '+seat,classId:'fighter',speciesId:'human',backgroundId:'soldier'}});
  await send('TABLE_START');const before=read(),initial=Object.fromEntries(players.map(id=>[id,{inventory:before.actors[id].inventory,equipment:before.actors[id].pilot!.sheet.equipment,gold:before.actors[id].hero.gold}]));
  for(let seat=0;seat<2;seat++){
   if(read().floor!==players[seat])await send('FLOOR_PASS',players.indexOf(read().floor),{target_player_id:players[seat]});
   const commit=await act('mastery:learn:fighter:greatsword',seat),learned=read();
   assert.deepEqual((learned.actors[players[seat]] as MasterySession).partyMasteryTraining!.byClass.fighter,['greatsword']);
   store.close();store=openStore(file);await send('SEAT_RESUME',seat);assert.deepEqual(read(),learned);
   assert.equal((await store.table.handle(commit)).result,'duplicate');assert.deepEqual(read(),learned);
  }
  const learned=read();for(const id of players)assert.deepEqual({inventory:learned.actors[id].inventory,equipment:learned.actors[id].pilot!.sheet.equipment,gold:learned.actors[id].hero.gold},initial[id]);
  await act('encounter',players.indexOf(learned.floor));let s=read(),safety=0;
  while(s.combat?.window&&safety++<8){const w=s.combat.window,eligible=w.eligible[0];await send('REACTION_DECISION',players.indexOf(eligible),{window_id:w.id,decision:'decline'});s=read()}
  assert.equal(s.phase,'combat');let active='',seat=0,attackAction='';
  for(let step=0;step<24;step++){
   s=read();assert.equal(s.phase,'combat');const c=s.combat!;
   if(c.window){await send('REACTION_DECISION',players.indexOf(c.window.eligible[0]),{window_id:c.window.id,decision:'decline'});continue}
   active=c.state.initiative[c.state.activeIndex].actorId;seat=players.indexOf(active);assert.ok(seat>=0);
   const choices=partyCombatView(c,s.actors,active).actions;attackAction=choices.find(a=>a.id.startsWith('attack:'))?.id??'';
   if(attackAction)break;
   const next=choices.find(a=>a.id==='move:5')??choices.find(a=>a.id==='end-turn');assert.ok(next);await act(next.id,seat);
  }
  assert.ok(attackAction,'a living hero reaches a real offered target');const attack=await act(attackAction,seat);const after=read();assert.ok(after.combat!.lastRoll);assert.equal(after.combat!.lastRoll!.actorId,active);
  assert.ok(after.combat!.lastRoll!.face>=1&&after.combat!.lastRoll!.face<=20);assert.equal(after.combat!.state.ledger.attacksRemaining,0);
  const pendingMastery=after.combat!.window?.trigger==='weapon_mastery';
  if(pendingMastery){const view=store.table.project(campaign,mode==='shared_device'?players[0]:players[seat]);assert.equal(view.combat!.window!.kind,'decision');assert.equal(view.combat!.window!.consumesReaction,false)}
  store.close();store=openStore(file);assert.equal((await store.table.handle(attack)).result,'duplicate');assert.deepEqual(read(),after);
  if(pendingMastery){const w=read().combat!.window!;await send('REACTION_DECISION',seat,{window_id:w.id,decision:'use',action_id:'mastery:graze'});assert.equal(read().combat!.state.actors[active].reactionAvailable,after.combat!.state.actors[active].reactionAvailable)}
  writeFileSync(resolve(dir,'report.json'),JSON.stringify({status:'pass',mode,locale,workflow:'Real create/start; both explicit training actions; no equipment grant; SQLite reopen/resume/receipt replay; encounter and crypto weapon attack; attack receipt replay',masteryDecisionExercised:pendingMastery,attackFace:after.combat!.lastRoll!.face,boundary:'Actual store and SQLite, no scene injection. Native property effects all8 additionally exercised by deterministic reducer tests. Tactical Master9+, browser, voice, device and owner acceptance not exercised.'},null,2));
 }finally{store.close()}
});
