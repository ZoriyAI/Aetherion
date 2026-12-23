import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,type ChildProcess} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createServer,type AddressInfo} from 'node:net';
import {resolve} from 'node:path';
import Database from 'better-sqlite3';
import {WebSocket} from 'ws';
import {createBalanceHero,beginEncounter,type RNG} from '../src/game.ts';
import {startSession,type Session} from '../src/session.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {ensureClassCombat} from '../src/class-actions.ts';
import {hydrateSoloGrid} from '../src/solo-grid.ts';
import {beginPartyCombat} from '../src/party-combat.ts';
import {hydratePartyGrid} from '../src/party-grid.ts';
import {openStore} from '../src/store.ts';
import {soloFixtureJson,partyFixtureJson} from './fixtures/tactical-state.ts';
import type {Scene} from '../src/table-scene.ts';
import type {Config} from '../src/contract.ts';

const low:RNG=lo=>lo;
const wait=async(check:()=>boolean|Promise<boolean>,label:string)=>{
 for(let i=0;i<200;i++){if(await check())return;await new Promise(done=>setTimeout(done,25));}
 throw Error('Timeout: '+label);
};
type Packet=Record<string,unknown>;
async function connection(port:number){
 const ws=new WebSocket(`ws://127.0.0.1:${port}/play`),frames:Packet[]=[];
 let error:Error|undefined;
 ws.on('error',e=>{error=e;});ws.on('message',data=>frames.push(JSON.parse(String(data))));
 await wait(()=>{if(error)throw error;return frames.some(frame=>frame.type==='HELLO');},'HELLO');
 return {close:()=>ws.close(),async send(packet:Packet){
  const from=frames.length;ws.send(JSON.stringify(packet));
  await wait(()=>{if(error)throw error;return frames.slice(from).some(frame=>frame.turn_id===packet.turn_id);},String(packet.type));
  return frames.slice(from).find(frame=>frame.turn_id===packet.turn_id)!;
 }};
}

test('Actual WebSocket server: RU/EN solo and both table modes execute named-weapon declarations once, preserve rejected state, and replay after restart',async()=>{
 const out=resolve('.local/dice-speech/server',randomUUID());mkdirSync(out,{recursive:true});
 const file=resolve(out,'proof.sqlite');let store=openStore(file);
 const cases:{kind:'solo'|'table';locale:string;mode?:string;stowed?:boolean;campaign:string;player:string;token?:string;text:string;wrong:string;packet?:Packet;after?:string}[]=[];
 const seedDb=new Database(file);seedDb.pragma('journal_mode=PERSIST');seedDb.pragma('temp_store=MEMORY');
 for(const locale of ['ru-RU','en-US'] as const){
  const config:Config={locale,setting:'fantasy',strictDnd2024:true,heroName:'Speech QA',archetype:'STRIKER',classId:'fighter',speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:'Frontier',lines:'',veils:''};
  for(const text of locale==='ru-RU'?['Я атакую дозорного мечом','Бью стражника мечом']:['I attack the sentry with my sword','Hit the guard with a greatsword']){
   const campaign=randomUUID(),player=randomUUID(),g=beginEncounter(startSession(createBalanceHero('STRIKER',3,low,0,{...config,worldRoster:buildWorldRoster(config,campaign)})),'low',low) as Session;
   g.enemy!.zone=0;g.enemy!.hp=g.enemy!.maxHp=200;g.enemy!.name={ru:'Дозорный',en:'Sentry'};g.enemy!.minion=undefined;ensureClassCombat(g);hydrateSoloGrid(g);
   seedDb.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES(?,?,1,?)').run(campaign,player,soloFixtureJson(campaign,g));
   cases.push({kind:'solo',locale,campaign,player,text,wrong:locale==='ru-RU'?'Бью дозорного кинжалом':'I attack the sentry with my dagger'});
  }
  for(const mode of ['shared_device','multi_device'] as const)for(const stowed of [false,true]){
   const campaign=randomUUID(),player=randomUUID(),other=randomUUID();let version=0;
   const packet=(type:string,extra:Packet={})=>({type,campaign_id:campaign,player_id:player,turn_id:randomUUID(),state_version:version,...extra});
   const created=await store.table.create(packet('SESSION_CREATE',{offline:true,player_count:2,table_mode:mode,config:{...config,heroName:'',startLevel:5}}));
   const token=created.seat_token,tokens=[token,''],players:string[]=[player,other];
   const send=async(type:string,seat:number,extra:Packet={})=>{
    const reply=await store.table.handle({...packet(type,extra),player_id:mode==='shared_device'?player:players[seat],seat_token:mode==='shared_device'?token:tokens[seat],...(mode==='shared_device'?{seat_index:seat+1 as 1|2}:{})});
    version=store.table.project(campaign,player).state_version;return reply;
   };
   if(mode==='multi_device')tokens[1]=(await send('SEAT_JOIN',1,{invite_code:created.invite_code,locale})).seat_token!;
   else players[1]=store.table.project(campaign,player).seats[1].player_id;
   for(let seat=0;seat<2;seat++)await send('SEAT_READY',seat,{hero:{heroName:seat?'South':'North',playerRealName:seat?'QA Two':'QA One',classId:'fighter',speciesId:'human',backgroundId:'soldier'}});
   await send('TABLE_START',0);
   const s=JSON.parse((seedDb.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene;
   s.actors[player].pilot!.sheet.abilities.dex=30;
   const c=s.combat=beginPartyCombat(s.actors,low),grid=hydratePartyGrid(c);
   for(const [id,x,y] of [[player,0,0],[players[1],0,5],['npc-guard',5,0],['npc-mage',70,70]] as const){Object.assign(grid.tokens[id],{x,y});c.positions[id]=x;}
   for(const id of ['npc-guard','npc-mage'])c.state.actors[id].hp=c.state.actors[id].maxHp=1000;
   if(stowed)c.weaponsStowed=[player];hydratePartyGrid(c);s.phase='combat';s.floor=player;s.campaign!.battles=1;
   seedDb.prepare('UPDATE campaigns SET state=? WHERE id=?').run(partyFixtureJson(campaign,s),campaign);
   cases.push({kind:'table',locale,mode,stowed,campaign,player,token,text:locale==='ru-RU'?'Бью стражника мечом':'I attack the guard with my sword',wrong:stowed?(locale==='ru-RU'?'Я атакую дозорного мечом':'I attack the guard with my sword'):(locale==='ru-RU'?'Бью стражника кинжалом':'I attack the guard with my dagger')});
  }
 }
 store.close();seedDb.close();
 const socket=createServer();await new Promise<void>(done=>socket.listen(0,'127.0.0.1',done));const port=(socket.address() as AddressInfo).port;await new Promise<void>(done=>socket.close(()=>done()));
 let server:ChildProcess|undefined;
 const start=async()=>{
  server=spawn(process.execPath,['src/server.ts'],{cwd:resolve('.'),env:{...process.env,PORT:String(port),AETHERION_DB:file,AETHERION_LAN:'0',AETHERION_HOST:'127.0.0.1',AETHERION_WIFI_HOST:'',AETHERION_LLM_URL:'',AETHERION_SPEECH_URL:''},stdio:'ignore'});
  await wait(async()=>{if(server!.exitCode!==null)throw Error('Server exited');try{return(await fetch(`http://127.0.0.1:${port}/health`)).ok;}catch{return false;}},'health');
 };
 const stop=async()=>{if(!server||server.exitCode!==null)return;const child=server;await new Promise<void>(done=>{child.once('exit',()=>done());child.kill('SIGTERM');});server=undefined;};
 const db=new Database(file,{readonly:true});
 const read=(id:string)=>(db.prepare('SELECT state FROM campaigns WHERE id=?').get(id) as {state:string}).state;
 const version=(id:string)=>(db.prepare('SELECT state_version FROM campaigns WHERE id=?').get(id) as {state_version:number}).state_version;
 try{
  await start();
  for(const c of cases){
   const client=await connection(port);
   try{
    const packet=(type:string,extra:Packet={})=>({type,campaign_id:c.campaign,player_id:c.player,turn_id:randomUUID(),state_version:version(c.campaign),...(c.kind==='table'?{seat_token:c.token,...(c.mode==='shared_device'?{seat_index:1}:{})}:{}),...extra});
    const before=read(c.campaign),initial=JSON.parse(before);
    await client.send(packet(c.kind==='solo'?'RESUME':'SEAT_RESUME'));
    const negative=c.locale==='ru-RU'?'Я не атакую дозорного мечом':'I do not attack the guard with my sword';
    for(const text of [c.wrong,negative]){
     const reply=await client.send(packet(c.kind==='solo'?'TURN':'TABLE_PROPOSE',c.kind==='solo'?{action:'say',text}:{text,intent_mode:'declaration'}));
     if(c.kind==='solo'){assert.equal(reply.type,'ERROR');assert.equal(reply.code,'clarification');assert.equal(read(c.campaign),before);}
     else {const current=JSON.parse(read(c.campaign));assert.deepEqual(current.combat,initial.combat);assert.equal(current.shared?.plans.length??0,0);assert.equal(current.proposal,undefined);}
    }
    if(c.stowed){
     assert.equal((await client.send(packet('TABLE_ACTION',{action:'draw-weapon'}))).result,'ok');
     const drawn=JSON.parse(read(c.campaign));assert.ok(!drawn.combat.weaponsStowed.includes(c.player));assert.equal(drawn.shared?.plans.length??0,0);assert.equal(drawn.combat.state.ledger.attacksMade,initial.combat.state.ledger.attacksMade);
    }
    c.packet=packet(c.kind==='solo'?'TURN':'TABLE_PROPOSE',c.kind==='solo'?{action:'say',text:c.text}:{text:c.text,intent_mode:'declaration'});
    const reply=await client.send(c.packet);assert.equal(reply.result,'ok',c.text);const after=JSON.parse(read(c.campaign));
    if(c.kind==='solo'){
     assert.equal(after.pending.kind,'attack');assert.ok(after.pending.face>=1&&after.pending.face<=20);assert.equal(after.enemy.hp,initial.enemy.hp);
     const pending=(reply.view as {pendingRoll:{face?:number;label:string}}).pendingRoll;assert.ok(pending.label);assert.equal(pending.face,undefined);assert.deepEqual(after.pilot.sheet.equipment,initial.pilot.sheet.equipment);
    }else{
     assert.equal(after.shared?.plans.length??0,0);assert.equal(after.proposal,undefined);assert.equal(after.combat.state.ledger.attacksMade,initial.combat.state.ledger.attacksMade+1);assert.equal(after.combat.lastRoll.kind,'attack');
     assert.deepEqual(after.actors[c.player].pilot.sheet.equipment,initial.actors[c.player].pilot.sheet.equipment);
    }
    c.after=read(c.campaign);
   }finally{client.close();}
  }
  await stop();await start();
  for(const c of cases){const client=await connection(port);try{assert.equal((await client.send(c.packet!)).result,'duplicate');assert.equal(read(c.campaign),c.after);}finally{client.close();}}
  writeFileSync(resolve(out,'report.json'),JSON.stringify({status:'pass',scope:'Actual local server WebSocket, retained isolated fixtures, SQLite, server dice and restart replay; physical speech/device and owner acceptance unexecuted',cases:cases.map(({kind,locale,mode,stowed,text})=>({kind,locale,mode,stowed,text,status:'pass'}))},null,2));
 }finally{await stop();db.close();}
});
