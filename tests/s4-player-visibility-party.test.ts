import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawn,type ChildProcess} from 'node:child_process';
import {createServer,type AddressInfo} from 'node:net';
import Database from 'better-sqlite3';
import {WebSocket} from 'ws';
import {openStore} from '../src/store.ts';
import {beginPartyCombat,partyCombatStep,partyCombatView} from '../src/party-combat.ts';
import {projectPartyPlayerCombat} from '../src/player-visibility.ts';
import {partyFixtureJson} from './fixtures/tactical-state.ts';
import type {Scene} from '../src/table-scene.ts';
import type {Config} from '../src/contract.ts';
type Packet=Record<string,any>;
const low=(lo:number)=>lo;
const wait=async(check:()=>boolean|Promise<boolean>,label:string)=>{for(let n=0;n<400;n++){if(await check())return;await new Promise(done=>setTimeout(done,25));}throw Error('Timeout: '+label);};

test('party player projection strips other/NPC roll modifiers and hidden grapple DC while preserving internal API and own results',()=>{
 const raw={grapples:[{from:'foe',to:'self',dc:97,reach:5},{from:'self',to:'foe',dc:15,reach:5}],lastRoll:{actorId:'foe',kind:'saving-throw' as const,ability:'str' as const,face:3,bonus:84,total:87,success:false,bardicBonus:2},log:['Trap DC 97. Foe — 87 · failed. Foe: STR 3+84 = 87 / DC 97.'],actions:[{id:'mastery:topple',label:'Topple DC 97'}]};
 const before=structuredClone(raw),publicView=projectPartyPlayerCombat(raw,null,'en-US'),self=projectPartyPlayerCombat(raw,'self','en-US');
 assert.deepEqual(publicView.grapples.map(g=>g.dc),[null,null]);assert.deepEqual(self.grapples.map(g=>g.dc),[null,15]);
 assert.deepEqual(publicView.lastRoll,{actorId:'foe',kind:'saving-throw',ability:'str',face:3,success:false});
 assert.doesNotMatch(JSON.stringify(publicView),/\b97\b|\b84\b|\b87\b|bardicBonus|"bonus"|"total"/);
 assert.deepEqual(projectPartyPlayerCombat({...raw,lastRoll:{...raw.lastRoll,actorId:'self'}},'self','en-US').lastRoll,{...raw.lastRoll,actorId:'self'});
 assert.deepEqual(raw,before);
});

test('actual shared/multi ROOM_SYNC in RU/EN hides grapple DC, NPC modifier and raw log thresholds; persisted/internal state unchanged',async()=>{
 const out=mkdtempSync('/tmp/aetherion-s4-party-privacy-proof-'),file=resolve(out,'proof.sqlite'),store=openStore(file),db=new Database(file);
 db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');
 const fixtures:{campaign:string;player:string;token:string;locale:string;mode:string;state:string}[]=[];
 for(const locale of ['ru-RU','en-US'] as const)for(const mode of ['shared_device','multi_device'] as const){
  const campaign=randomUUID(),owner=randomUUID(),other=randomUUID(),config:Config={locale,setting:'fantasy',strictDnd2024:true,heroName:'',archetype:'STRIKER',classId:'fighter',speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:'Frontier',lines:'',veils:''};
  const created=await store.table.create({type:'SESSION_CREATE',campaign_id:campaign,player_id:owner,turn_id:randomUUID(),state_version:0,offline:true,player_count:2,table_mode:mode,config});
  const packet=(type:string,extra:Packet={})=>({type,campaign_id:campaign,player_id:owner,turn_id:randomUUID(),state_version:store.table.project(campaign,owner).state_version,...extra});
  const tokens=[created.seat_token,''],players:string[]=[owner,other];
  if(mode==='multi_device')tokens[1]=(await store.table.handle(packet('SEAT_JOIN',{player_id:other,invite_code:created.invite_code,locale}))).seat_token!;
  else players[1]=store.table.project(campaign,owner).seats[1].player_id;
  for(let seat=0;seat<2;seat++)await store.table.handle(packet('SEAT_READY',{player_id:mode==='shared_device'?owner:players[seat],seat_token:mode==='shared_device'?tokens[0]:tokens[seat],...(mode==='shared_device'?{seat_index:seat+1}:{}),hero:{heroName:seat?'South':'North',playerRealName:seat?'B':'A',classId:'fighter',speciesId:'dwarf',backgroundId:'soldier'}}));
  await store.table.handle(packet('TABLE_START',{seat_token:tokens[0],...(mode==='shared_device'?{seat_index:1}:{})}));
  const s=JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene;
  s.actors[owner].pilot!.sheet.abilities.dex=30;s.actors[owner].hero.stats.dex=30;
  const c=s.combat=beginPartyCombat(s.actors,low);s.phase='combat';s.floor=owner;
  partyCombatStep(c,s.actors,owner,'stow-weapon',low);partyCombatStep(c,s.actors,owner,'grapple:npc-guard',low);
  assert.ok(c.grapples!.length);assert.equal(c.lastRoll!.actorId,'npc-guard');
  const raw=partyCombatView(c,s.actors,owner);assert.equal(raw.grapples[0].dc,c.grapples![0].dc);assert.equal(raw.lastRoll!.bonus,c.lastRoll!.bonus);
  const state=partyFixtureJson(campaign,s);db.prepare('UPDATE campaigns SET state=? WHERE id=?').run(state,campaign);
  fixtures.push({campaign,player:mode==='shared_device'?owner:other,token:mode==='shared_device'?tokens[0]:tokens[1],locale,mode,state});
 }
 store.close();
 const net=createServer();await new Promise<void>(done=>net.listen(0,'127.0.0.1',done));const port=(net.address() as AddressInfo).port;await new Promise<void>(done=>net.close(()=>done()));
 const server:ChildProcess=spawn(process.execPath,['src/server.ts'],{env:{...process.env,PORT:String(port),AETHERION_DB:file,AETHERION_HOST:'127.0.0.1',AETHERION_LAN:'0',AETHERION_WIFI_HOST:'',AETHERION_LLM_URL:''},stdio:'ignore'});
 const reports:Packet[]=[];
 try{
  await wait(async()=>{if(server.exitCode!==null)throw Error('Server exited');try{return(await fetch(`http://127.0.0.1:${port}/health`)).ok;}catch{return false;}},'server health');
  for(const f of fixtures){
   const ws=new WebSocket(`ws://127.0.0.1:${port}/play`),frames:Packet[]=[];ws.on('message',data=>frames.push(JSON.parse(String(data))));
   try{
    await wait(()=>frames.some(packet=>packet.type==='HELLO'),'HELLO');const turn=randomUUID();
    ws.send(JSON.stringify({type:'SEAT_RESUME',campaign_id:f.campaign,player_id:f.player,turn_id:turn,state_version:0,seat_token:f.token}));
    await wait(()=>frames.some(packet=>packet.turn_id===turn),'ROOM_SYNC');const reply=frames.find(packet=>packet.turn_id===turn)!;
    assert.equal(reply.type,'ROOM_SYNC');assert.ok(reply.combat.grapples.length);assert.equal(reply.combat.grapples[0].dc,null);
    assert.equal(reply.combat.lastRoll.actorId,'npc-guard');assert.equal('bonus' in reply.combat.lastRoll,false);assert.equal('total' in reply.combat.lastRoll,false);
    assert.doesNotMatch(JSON.stringify([reply.gm,reply.log,reply.combat.log]),/(?:DC|СЛ)\s*\d+/iu);
    assert.doesNotMatch(JSON.stringify([reply.gm,reply.log,reply.combat.log]),/(?:STR|DEX|CON|СИЛ|ЛОВ|ТЕЛ)\s*\d+\s*[-+]\s*\d+\s*=\s*\d+/iu);
    const saved=(db.prepare('SELECT state FROM campaigns WHERE id=?').get(f.campaign) as {state:string}).state;assert.equal(saved,f.state);
    reports.push({mode:f.mode,locale:f.locale,status:'pass',grapples:reply.combat.grapples,lastRoll:reply.combat.lastRoll});
   }finally{ws.close();}
  }
 }finally{
  if(server.exitCode===null&&server.signalCode===null) {
   await new Promise<void>(done=>{server.once('exit',()=>done());server.kill('SIGTERM');});
  }
  db.close();
  writeFileSync(resolve(out,'report.json'),JSON.stringify({scope:'Actual isolated child server ROOM_SYNC; private raw API/save retains full values.',cases:reports},null,2));console.log('Retained party-privacy evidence: '+out);
 }
});
