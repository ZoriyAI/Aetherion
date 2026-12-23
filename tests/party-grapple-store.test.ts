import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import Database from 'better-sqlite3';
import {openStore} from '../src/store.ts';
import {beginPartyCombat} from '../src/party-combat.ts';
import type {Scene} from '../src/table-scene.ts';
import {partyFixtureJson} from './fixtures/tactical-state.ts';
for(const mode of ['shared_device','multi_device'] as const)for(const locale of ['ru-RU','en-US'] as const)test(`${mode} ${locale}: real Grapple declaration, actual save, SQLite reopen and duplicate replay`,async()=>{
 const dir=mkdtempSync(join(tmpdir(),'aetherion-party-grapple-')),file=join(dir,'table.sqlite');let store=openStore(file),version=0;
 const campaign=randomUUID(),players:string[]=[randomUUID(),randomUUID()],tokens:string[]=[];
 type Packet=Parameters<typeof store.table.handle>[0];
 const packet=(type:string,seat=0,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat],turn_id:randomUUID(),state_version:version,seat_token:mode==='shared_device'?tokens[0]:tokens[seat],...(mode==='shared_device'&&type!=='SEAT_RESUME'?{seat_index:seat+1 as 1|2}:{}),...extra});
 const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene;}finally{db.close();}};
 const send=async(type:string,seat=0,extra:Partial<Packet>={})=>{const result=await store.table.handle(packet(type,seat,extra));version=store.table.project(campaign,players[0]).state_version;return result;};
 try{
  const created=await store.table.create(packet('SESSION_CREATE',0,{offline:true,player_count:2,table_mode:mode,config:{heroName:'',archetype:'STRIKER',locale,setting:'fantasy',tone:'heroic',worldPrompt:'A market town',scope:'campaign',lines:'',veils:'',strictDnd2024:true,startLevel:5}}));tokens[0]=created.seat_token;
  if(mode==='multi_device')tokens[1]=(await send('SEAT_JOIN',1,{invite_code:created.invite_code,locale})).seat_token!;else players[1]=store.table.project(campaign,players[0]).seats[1].player_id;
  for(let seat=0;seat<2;seat++)await send('SEAT_READY',seat,{hero:{heroName:seat===0?'Erin':'Dana',playerRealName:'QA',classId:'fighter',speciesId:'elf',backgroundId:'soldier'}});
  await send('TABLE_START');
  const s=read();s.actors[players[0]].pilot!.sheet.abilities.dex=20;s.actors[players[1]].pilot!.sheet.abilities.dex=18;
  s.combat=beginPartyCombat(s.actors,lo=>lo);s.phase='combat';s.floor=players[0];s.campaign!.battles=1;
  store.close();const db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');db.prepare('UPDATE campaigns SET state=? WHERE id=?').run(partyFixtureJson(campaign,s),campaign);db.close();store=openStore(file);
  await send('TABLE_ACTION',0,{action:'stow-weapon'});
  const before=read(),request=packet('TABLE_PROPOSE',0,{text:locale==='ru-RU'?'Захватываю дозорного':'I grapple the guard',intent_mode:'declaration'});
  assert.equal((await store.table.handle(request)).result,'ok');version=store.table.project(campaign,players[0]).state_version;
  const resolved=read(),combat=resolved.combat!;
  assert.equal(combat.state.ledger.action,'Attack');assert.equal(combat.state.ledger.attacksMade,1);assert.equal(combat.state.ledger.attacksRemaining,1);
  assert.equal(combat.lastRoll!.actorId,'npc-guard');assert.equal(combat.lastRoll!.kind,'saving-throw');assert.equal(combat.lastRoll!.ability,'str');assert.ok(Number.isInteger(combat.lastRoll!.face)&&combat.lastRoll!.face>=1&&combat.lastRoll!.face<=20);
  assert.equal(combat.grapples!.some(g=>g.from===players[0]&&g.to==='npc-guard'),!combat.lastRoll!.success);
  assert.equal(combat.state.actors['npc-guard'].hp,before.combat!.state.actors['npc-guard'].hp);assert.equal(combat.state.actors[players[0]].reactionAvailable,before.combat!.state.actors[players[0]].reactionAvailable);
  assert.deepEqual(combat.profiles[players[0]].standardSlots,before.combat!.profiles[players[0]].standardSlots);
  store.close();store=openStore(file);assert.equal((await store.table.handle(request)).result,'duplicate');assert.deepEqual(read(),resolved);
  await send('SEAT_RESUME');assert.deepEqual(read().combat!.grapples,combat.grapples);assert.deepEqual(read().combat!.lastRoll,combat.lastRoll);
 }finally{store.close();}
});
