import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {openStore} from '../src/store.ts';
import {beginPartyCombat,partyCombatView} from '../src/party-combat.ts';
import type {Scene} from '../src/table-scene.ts';
import {partyFixtureJson} from './fixtures/tactical-state.ts';

for(const mode of ['shared_device','multi_device'] as const)test(`${mode}: real Ready preparation and cancellation retain their costs and held state across store reopen`,async()=>{
 const file=join(mkdtempSync('/tmp/aetherion-s4-ready-store-'),'table.sqlite');
 let store=openStore(file),version=0;
 const campaign=randomUUID(),players:string[]=[randomUUID(),randomUUID()],tokens:string[]=[];
 type Packet=Parameters<typeof store.table.handle>[0];
 const packet=(type:string,seat=0,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat],turn_id:randomUUID(),state_version:version,seat_token:mode==='shared_device'?tokens[0]:tokens[seat],...(mode==='shared_device'&&type!=='SEAT_RESUME'?{seat_index:seat+1 as 1|2}:{}),...extra});
 const created=await store.table.create(packet('SESSION_CREATE',0,{offline:true,player_count:2,table_mode:mode,config:{heroName:'',archetype:'CASTER',locale:'en-US',worldPrompt:'A coastal town',setting:'fantasy',tone:'heroic',scope:'campaign',lines:'',veils:'',strictDnd2024:true,startLevel:5}}));tokens[0]=created.seat_token;
 const send=async(type:string,seat=0,extra:Partial<Packet>={})=>{const response=await store.table.handle(packet(type,seat,extra));version=store.table.project(campaign,players[0]).state_version;return response;};
 const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene;}finally{db.close();}};
 try{
  if(mode==='multi_device')tokens[1]=(await send('SEAT_JOIN',1,{invite_code:created.invite_code,locale:'en-US'})).seat_token!;
  else players[1]=store.table.project(campaign,players[0]).seats[1].player_id;
  for(let seat=0;seat<2;seat++)await send('SEAT_READY',seat,{hero:{heroName:seat?'Companion':'Caster',playerRealName:seat?'QA Two':'QA One',classId:seat?'fighter':'wizard',speciesId:'human',backgroundId:seat?'soldier':'sage'}});
  await send('TABLE_START');
  const fixture=read();let initiativeDraw=0;
  fixture.combat=beginPartyCombat(fixture.actors,(min,max)=>++initiativeDraw===1?max:min);
  assert.equal(partyCombatView(fixture.combat,fixture.actors,players[0]).active,players[0]);
  fixture.phase='combat';fixture.floor=players[0];fixture.campaign!.battles++;
  store.close();const db=new Database(file);try{db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');db.prepare('UPDATE campaigns SET state=? WHERE id=?').run(partyFixtureJson(campaign,fixture),campaign);}finally{db.close();}store=openStore(file);
  const before=read(),slots=before.combat!.profiles[players[0]].standardSlots[0],declaration='ready-spell:spell:npc-mage:magic-missile:npc-guard';
  assert.ok(partyCombatView(before.combat!,before.actors,players[0]).actions.some(a=>a.id===declaration));
  await send('TABLE_ACTION',0,{action:declaration});
  let state=read();const plan=state.shared?.plans[0]??state.proposal;
  let confirmation:Packet|undefined;
  if(plan){
   assert.equal(state.combat!.profiles[players[0]].standardSlots[0],slots,'A draft must retain the slot');
   confirmation=packet('STAKE_CONFIRM',0,{proposal_id:plan.id,accept:true});await store.table.handle(confirmation);version=store.table.project(campaign,players[0]).state_version;
  }
  state=read();assert.equal(state.combat!.profiles[players[0]].standardSlots[0],slots-1);assert.equal(state.combat!.state.actors[players[0]].concentrating,'ready:magic-missile');
  const persisted=structuredClone(state.combat);store.close();store=openStore(file);
  assert.deepEqual(read().combat,persisted,'Held spell, paid slot, Ready action and Reaction survive restart exactly');
  if(confirmation){await store.table.handle(confirmation);assert.deepEqual(read().combat,persisted,'Replayed confirmation cannot pay twice');}
  await send('TABLE_ACTION',0,{action:'end-concentration'});state=read();const cancelPlan=state.shared?.plans[0]??state.proposal;
  if(cancelPlan)await send('STAKE_CONFIRM',0,{proposal_id:cancelPlan.id,accept:true});
  state=read();assert.equal(state.combat!.state.actors[players[0]].readied,null);assert.equal(state.combat!.readiedSpells?.[players[0]],undefined);
  assert.equal(state.combat!.profiles[players[0]].standardSlots[0],slots-1,'Dropping held energy never refunds a preparation cost');
  assert.equal(state.combat!.state.actors[players[0]].reactionAvailable,true,'Cancelling Concentration does not spend Reaction');
 }finally{store.close();}
});
