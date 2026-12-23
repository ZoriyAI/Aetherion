import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,type ChildProcess} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {createServer,type AddressInfo} from 'node:net';
import {resolve} from 'node:path';
import Database from 'better-sqlite3';
import {WebSocket} from 'ws';
import {createGame,createBalanceHero,beginEncounter} from '../src/game.ts';
import {startSession,sessionAct,sessionView,type Session} from '../src/session.ts';
import {buildWorldRoster} from '../src/world-roster.ts';
import {bladeTrap} from '../src/solo-traps.ts';
import {openStore} from '../src/store.ts';
import {soloFixtureJson} from './fixtures/tactical-state.ts';
import type {Config} from '../src/contract.ts';

type Packet=Record<string,any>;
const low=(lo:number)=>lo,hit=(lo:number,hi:number)=>hi===20?15:lo;
const wait=async(check:()=>boolean|Promise<boolean>,label:string)=>{
 for(let n=0;n<400;n++){if(await check())return;await new Promise(resolve=>setTimeout(resolve,25));}
 throw new Error('Timeout: '+label);
};
async function connect(port:number){
 const ws=new WebSocket(`ws://127.0.0.1:${port}/play`),frames:Packet[]=[];let failure:Error|undefined;
 ws.on('error',error=>{failure=error;});ws.on('message',data=>frames.push(JSON.parse(String(data))));
 await wait(()=>{if(failure)throw failure;return frames.some(frame=>frame.type==='HELLO');},'HELLO');
 return {close:()=>ws.close(),async send(packet:Packet){
  const start=frames.length;ws.send(JSON.stringify(packet));
  await wait(()=>{if(failure)throw failure;return frames.slice(start).some(frame=>frame.turn_id===packet.turn_id);},String(packet.type));
  return frames.slice(start).find(frame=>frame.turn_id===packet.turn_id)!;
 }};
}

test('actual solo WS privacy: RU/EN enemy/trap rolls, own public DC, enemy saves, legacy, duplicate, stale, reconnect and server restart',async()=>{
 const out=mkdtempSync('/tmp/aetherion-s4-player-visibility-'),file=resolve(out,'proof.sqlite');openStore(file).close();
 const db=new Database(file);db.pragma('journal_mode=PERSIST');db.pragma('temp_store=MEMORY');
 const cases:{kind:string;campaign:string;player:string;strict:boolean;locale:Config['locale'];roll?:Packet;after?:string;visible?:Packet}[]=[];
 for(const locale of ['ru-RU','en-US'] as const)for(const kind of ['attack','trap','death','spell-save','legacy']){
  const campaign=randomUUID(),player=randomUUID(),strict=kind!=='legacy';
  const config:Config={heroName:'Wire Hero',locale,setting:'fantasy',archetype:kind==='spell-save'?'SUPPORT':'STRIKER',classId:kind==='spell-save'?'cleric':'fighter',speciesId:'dwarf',backgroundId:'soldier',tone:'heroic',worldPrompt:'Frontier',lines:'',veils:'',strictDnd2024:strict};
  let g:Session;
  if(kind==='trap'){
   g=startSession(createGame({...config,worldRoster:buildWorldRoster(config,campaign)},low));const poi=g.pois.find(p=>p.id==='harbor:cache')!;
   poi.state='noticed';poi.bladeTrap={...bladeTrap(poi,1)!,detected:false};g=sessionAct(g,'trap-search:harbor:cache',undefined,low);
  }else{
   g=beginEncounter(startSession(createBalanceHero(config.archetype,kind==='spell-save'?5:3,low,0,{...config,worldRoster:buildWorldRoster(config,campaign)})),'low',low) as Session;
   g.enemy!.zone=0;g.enemy!.hp=g.enemy!.maxHp=500;g.hero.hp=g.hero.maxHp=500;
   if(kind==='death'){g.phase='death';g.hero.hp=0;g.hero.conditions=['Unconscious'];g=sessionAct(g,'death-save',undefined,low);}
   else if(kind==='spell-save'){
    g.pilot!.sheet.equipment!.weapon=null;g.pilot!.sheet.equipment!.shield=false;
    const action=sessionView(g).actions.find(a=>a.id.endsWith(':sacred-flame'));assert.ok(action);g=sessionAct(g,action.id,undefined,hit);
   }else g=sessionAct(g,'attack',undefined,hit);
  }
  db.prepare('INSERT INTO campaigns(id,owner,state_version,state) VALUES(?,?,1,?)').run(campaign,player,soloFixtureJson(campaign,g));
  cases.push({kind,campaign,player,strict,locale});
 }
 const net=createServer();await new Promise<void>(done=>net.listen(0,'127.0.0.1',done));const port=(net.address() as AddressInfo).port;await new Promise<void>(done=>net.close(()=>done()));
 let server:ChildProcess|undefined;const logs:string[]=[];
 const start=async()=>{
  server=spawn(process.execPath,['src/server.ts'],{cwd:resolve('.'),env:{...process.env,PORT:String(port),AETHERION_DB:file,AETHERION_LAN:'0',AETHERION_HOST:'127.0.0.1',AETHERION_WIFI_HOST:'',AETHERION_LLM_URL:'',AETHERION_SPEECH_URL:''},stdio:['ignore','pipe','pipe']});
  server.stdout!.on('data',value=>logs.push(String(value)));server.stderr!.on('data',value=>logs.push(String(value)));
  await wait(async()=>{if(server!.exitCode!==null)throw Error('Server exited '+logs.join(''));try{return(await fetch(`http://127.0.0.1:${port}/health`)).ok;}catch{return false;}},'actual server health');
 };
 const stop=async()=>{if(!server||server.exitCode!==null)return;const child=server;await new Promise<void>(done=>{child.once('exit',()=>done());child.kill('SIGTERM');});server=undefined;};
 const row=(campaign:string)=>db.prepare('SELECT state,state_version FROM campaigns WHERE id=?').get(campaign) as {state:string;state_version:number};
 const reports:Packet[]=[];
 try{
  await start();
  for(const c of cases){
   const client=await connect(port);
   try{
    const before=row(c.campaign),raw=JSON.parse(before.state) as Session;
    const packet=(type:string,extra:Packet={})=>({type,campaign_id:c.campaign,player_id:c.player,turn_id:randomUUID(),state_version:row(c.campaign).state_version,...extra});
    const resume=await client.send(packet('RESUME'));assert.equal(resume.type,'STATE_SYNC');assert.equal(row(c.campaign).state,before.state,'resume preserves private committed state');
    const shown=resume.view;assert.equal(shown.hero.hp,raw.hero.hp);
    if(c.strict){
     if(raw.enemy){assert.equal(shown.enemy.hp,null);assert.equal(shown.enemy.maxHp,null);assert.equal(shown.enemy.alive,true);}
     assert.equal(shown.pendingRoll.dc,c.kind==='death'?10:c.kind==='spell-save'?raw.pending!.dc:null);
     assert.equal(shown.pendingRoll.bonus,c.kind==='spell-save'?null:raw.pending!.bonus);
    }else{assert.equal(shown.enemy.hp,raw.enemy!.hp);assert.equal(shown.pendingRoll.dc,raw.pending!.dc);}
    c.roll=packet('TURN',{action:'roll',...(resume.geometry_digest?{geometry_digest:resume.geometry_digest}:{})});
    const result=await client.send(c.roll);assert.equal(result.type,'STATE_SYNC');assert.equal(result.result,'ok');
    const after=row(c.campaign),resolved=JSON.parse(after.state) as Session;c.after=after.state;c.visible=result.view;
    assert.equal(result.view.lastRoll.face,raw.pending!.face,'actual committed face revealed once');
    assert.equal(result.view.lastRoll.success,resolved.lastRoll!.success,'real authoritative outcome');
    assert.equal(result.view.hero.hp,resolved.hero.hp,'real hero damage remains public');
    if(c.strict){
     if(resolved.enemy){assert.equal(result.view.enemy.hp,null);assert.equal(result.view.enemy.maxHp,null);}
     assert.equal(result.view.lastRoll.dc,c.kind==='death'?10:c.kind==='spell-save'?raw.pending!.dc:null);
     if(c.kind==='spell-save'){assert.equal(result.view.lastRoll.bonus,null);assert.equal(result.view.lastRoll.total,null);}
     else assert.equal(result.view.lastRoll.total,resolved.lastRoll!.total);
    }
    if(c.kind==='attack')assert.ok(resolved.enemy!.hp<raw.enemy!.hp,'real damage applied privately');
    const duplicate=await client.send(c.roll);assert.equal(duplicate.result,'duplicate');assert.deepEqual(duplicate.view,result.view);assert.equal(row(c.campaign).state,after.state,'duplicate cannot reroll or spend');
    const stale=await client.send(packet('TURN',{state_version:0,action:'roll'}));assert.equal(stale.result,'stale');assert.deepEqual(stale.view,result.view);assert.equal(row(c.campaign).state,after.state);
    const reconnected=await connect(port);try{const restored=await reconnected.send(packet('RESUME'));assert.deepEqual(restored.view,result.view);}finally{reconnected.close();}
    reports.push({kind:c.kind,locale:c.locale,status:'pass',privateDc:raw.pending!.dc,publicDc:result.view.lastRoll.dc,privateHp:resolved.enemy?.hp??null,publicHp:result.view.enemy?.hp??null});
   }finally{client.close();}
  }
  await stop();await start();
  for(const c of cases){const client=await connect(port);try{
   const resumed=await client.send({type:'RESUME',campaign_id:c.campaign,player_id:c.player,turn_id:randomUUID(),state_version:row(c.campaign).state_version});
   assert.deepEqual(resumed.view,c.visible);assert.equal(row(c.campaign).state,c.after);
   const duplicate=await client.send(c.roll!);assert.equal(duplicate.result,'duplicate');assert.deepEqual(duplicate.view,c.visible);assert.equal(row(c.campaign).state,c.after);
  }finally{client.close();}}
 }finally{
  await stop();db.close();writeFileSync(resolve(out,'report.json'),JSON.stringify({scope:'Real private child server, WS, SQLite and retained committed rolls. Source fixtures only initialize isolated campaigns; no owner/device acceptance.',cases:reports},null,2));writeFileSync(resolve(out,'server.txt'),logs.join(''));
  console.log('Retained player-visibility evidence: '+out);
 }
});
