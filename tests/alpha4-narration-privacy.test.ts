import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSharedPrivacy} from '../web/shared-privacy.js';
import {sharedNarration} from '../web/shared-narration.js';
import {createTableSession} from '../engine/shared_phone_table_orchestrator_v16.ts';
import {tableText} from '../web/shared-locale.js';
import type {Scene} from '../src/table-scene.ts';
import type {Config} from '../src/contract.ts';

const secret='PRIVATE_FIXTURE_ONLY: the hidden sluice DC is 19';
const seats=[{player_id:'one',seat_index:1,hero_name:'Lira'},{player_id:'two',seat_index:2,hero_name:'Aron'}];
const room=(changes:Record<string,unknown>={})=>({phase:'combat',gm:'The blade misses the arcane barrier.',turn_floor:'one',seats,reactions:[],combat:{turn:3,participants:[{id:'one',movementLeft:25},{id:'two',movementLeft:30}]},...changes});
const privatePacket=(turn_id='turn-one',seat_index=1)=>({type:'PRIVATE_INFO',turn_id,seat_index,observations:[secret]});
function held(){const p=createSharedPrivacy();p.open(1);assert.equal(p.hold('Space'),true);assert.equal(p.expect('turn-one'),true);return p;}

test('private reply requires the current held request and seat and is accepted only once',()=>{
 const p=held();
 assert.equal(p.accept(privatePacket('wrong')),null);assert.equal(p.accept(privatePacket('turn-one',2)),null);
 assert.deepEqual(p.accept(privatePacket()),[secret]);assert.equal(p.accept(privatePacket()),null);
 assert.equal(p.seat,1);assert.equal(p.release('Enter'),false);assert.equal(p.release('Space'),true);assert.equal(p.seat,null);
});

test('release, cover and reconnect invalidate old private replies without caching a body',()=>{
 for(const how of ['release','close'] as const){
  const p=held();if(how==='release')p.release('Space');else p.close();assert.equal(p.accept(privatePacket()),null);
  p.open(2);p.hold(9);p.expect('turn-two');assert.equal(p.accept(privatePacket()),null);
  assert.equal(p.accept({...privatePacket('turn-two',2),observations:[{secret}]}),null);
  assert.doesNotMatch(JSON.stringify(p),/PRIVATE_FIXTURE_ONLY/);
 }
 for(const seat of [0,5,1.5,NaN])assert.throws(()=>createSharedPrivacy().open(seat),/seat/);
});

test('a pending private request without a held button cannot disclose after accidental click',()=>{
 const p=createSharedPrivacy();p.open(1);assert.equal(p.expect('turn-one'),false);assert.equal(p.accept(privatePacket()),null);
 assert.equal(p.hold(4),true);assert.equal(p.hold(5),false);p.close();assert.equal(p.accept(privatePacket()),null);
});

test('public GM event remains audible when the combat handoff or a reaction also changes',()=>{
 for(const locale of ['ru-RU','en-US']){
  const previous=room({gm:'Old event',turn_floor:'two',combat:{turn:2,participants:[]}}),next=room();
  const cue=sharedNarration(next,previous,locale);
  assert.ok(cue.text.includes(next.gm));assert.ok(cue.text.includes('Lira'));assert.equal(cue.chimeSeat,1);
  const reaction=room({reactions:[{window_id:'window-1',seat:2,expires_at_ms:9000,options:[{id:'shield',label:'Shield'},{id:'decline',label:'Decline'}]}]});
  const response=sharedNarration(reaction,previous,locale,{now:1000});
  assert.ok(response.text.includes(reaction.gm));assert.ok(response.text.includes('Aron'));assert.ok(response.text.includes('Shield'));assert.equal(response.chimeSeat,2);
  assert.equal(sharedNarration(reaction,reaction,locale).text,'','unchanged ROOM_SYNC cannot replay narration');
 }
});

test('resume speaks one current-state summary, preserves the reaction deadline and does not replay old GM events',()=>{
 for(const locale of ['ru-RU','en-US']){
  const current=room({reactions:[{window_id:'window-1',seat:2,expires_at_ms:9000,options:[{id:'shield',label:'Shield'},{id:'decline',label:'Decline'}]}]});
  const before=structuredClone(current),cue=sharedNarration(current,current,locale,{resumed:true,now:1000});
  assert.ok(cue.text.includes(tableText(locale,'PartyConnected')));assert.ok(cue.text.includes(tableText(locale,'SecondsCount',{Count:8})));
  assert.ok(cue.text.includes('Aron'));assert.ok(cue.text.includes('Lira'));assert.ok(!cue.text.includes(current.gm));assert.deepEqual(current,before);
  assert.equal(sharedNarration(current,current,locale).text,'');
  const unbounded=room({reactions:[{window_id:'window-2',seat:2,expires_at_ms:null,options:[]}]});
  assert.ok(!sharedNarration(unbounded,unbounded,locale,{resumed:true,now:1000}).text.includes(tableText(locale,'SecondsCount',{Count:0})),'unknown deadline is not invented');
 }
});

test('privateInfo returns a private envelope without mutating public table state or narration',async()=>{
 const {privateInfo,publicDevice}=await import('../src/shared-device.ts');
 const scene={config:{locale:'en-US'},phase:'lobby',floor:'one',gm:'Public announcement',log:['Public log'],shared:{table:createTableSession(2,'shared_device',true),plans:[]},observations:{one:[secret],two:['OTHER_SEAT_PRIVATE']},actors:{one:{config:{heroName:'Lira'}},two:{config:{heroName:'Aron'}}}} as unknown as Scene;
 const before=structuredClone(scene),info=privateInfo(scene,'one',1);
 assert.equal(info.type,'PRIVATE_INFO');assert.deepEqual(info.observations,[secret]);assert.deepEqual(scene,before);
 assert.doesNotMatch(JSON.stringify(publicDevice(scene,['one','two'])),/PRIVATE_FIXTURE_ONLY|OTHER_SEAT_PRIVATE/);
 assert.equal(scene.shared!.table.privacyCurtain,null);assert.equal(scene.gm,'Public announcement');
});

test('real shared-store private observations stay out of ROOM_SYNC and public action stakes across locale resume and reopen',async()=>{
 const {openStore}=await import('../src/store.ts');
 const directory=mkdtempSync(join(tmpdir(),'aetherion-narration-privacy-')),file=join(directory,'table.sqlite');
 let store=openStore(file),version=0;
 const campaign=randomUUID(),player=randomUUID();let token:string|undefined;
 type Packet=Parameters<typeof store.table.handle>[0];
 const packet=(type:string,seat=1,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:player,turn_id:randomUUID(),state_version:version,seat_token:token,seat_index:seat as 1|2,...extra});
 const config:Config={heroName:'',archetype:'SPECIALIST',locale:'ru-RU',worldPrompt:'A gate and a hidden passage for a privacy test.',setting:'fantasy',tone:'mystery',scope:'campaign',lines:'',veils:'',strictDnd2024:true};
 const view=()=>store.table.project(campaign,player);
 const send=async(type:string,seat=1,extra:Partial<Packet>={})=>{const result=await store.table.handle(packet(type,seat,extra));version=view().state_version;return result;};
 try{
  const created=await store.table.create(packet('SESSION_CREATE',1,{player_count:2,table_mode:'shared_device',offline:true,config}));token=created.seat_token;
  await send('SEAT_READY',1,{hero:{heroName:'Lira',playerRealName:'Private QA One',classId:'wizard',speciesId:'elf',backgroundId:'sage'}});
  await send('SEAT_READY',2,{hero:{heroName:'Aron',playerRealName:'Private QA Two',classId:'cleric',speciesId:'human',backgroundId:'acolyte'}});
  await send('TABLE_START');await send('TABLE_ACTION',1,{action:'inspect'});
  const plan=view().plans![0];await send('STAKE_CONFIRM',1,{proposal_id:plan.id,accept:true});
  const before=view(),response=await send('PRIVATE_REVEAL',1),lines=response.privateInfo!.observations;
  assert.equal(view().narration_seq,before.narration_seq);assert.equal(response.audience,'self');assert.ok(lines.length>0);assert.equal(response.privateInfo!.seat_index,1);
  for(const line of lines)assert.ok(!JSON.stringify(before).includes(line));assert.deepEqual(before.observations,[]);assert.deepEqual(before.whispers,[]);
  assert.deepEqual((await send('PRIVATE_REVEAL',2)).privateInfo!.observations,[]);
  await send('SEAT_RESUME',1,{locale:'en-US',state_version:0});const resumed=view();assert.equal(resumed.narration_seq,before.narration_seq);assert.equal(resumed.state_version,before.state_version);
  for(const line of lines)assert.ok(!JSON.stringify(resumed).includes(line));assert.deepEqual(resumed.last_public_roll,before.last_public_roll);
  store.close();store=openStore(file);assert.deepEqual(view(),resumed);
  assert.deepEqual((await send('PRIVATE_REVEAL',1)).privateInfo!.observations,lines);
  console.log(JSON.stringify({proof:'shared-narration-privacy',retainedDatabase:file,privateAudience:'self',resumeVersion:'unchanged',publicReadback:'no private observation'}));
 }finally{store.close();}
});

test('public narration sequence emits unseen resume events once, including identical text, and rejects old sequences',()=>{
 for(const locale of ['ru-RU','en-US']){
  const previous=room({narration_seq:40}),sameText=room({narration_seq:41});
  const unseen=sharedNarration(sameText,previous,locale,{resumed:true,lastNarrationSeq:40});
  assert.ok(unseen.text.includes(sameText.gm));assert.equal(unseen.narrationSeq,41);
  const acknowledged=sharedNarration(sameText,previous,locale,{resumed:true,lastNarrationSeq:41});
  assert.ok(!acknowledged.text.includes(sameText.gm));assert.equal(acknowledged.narrationSeq,null);
  assert.equal(sharedNarration(sameText,sameText,locale,{lastNarrationSeq:41}).text,'');
  const reload=sharedNarration(sameText,null,locale,{resumed:true,lastNarrationSeq:41});
  assert.ok(!reload.text.includes(sameText.gm),'persisted cursor prevents old event after full reload');
  assert.equal(sharedNarration(room({narration_seq:39,gm:'Stale GM'}),sameText,locale,{lastNarrationSeq:41}).text,'');
  assert.ok(!unseen.text.includes(secret));
 }
});

test('public sequence persists independently of capped history; legacy saves use campaign version and read-only resume preserves it',async()=>{
 const {openStore}=await import('../src/store.ts');
 const {default:Database}=await import('better-sqlite3');
 const directory=mkdtempSync(join(tmpdir(),'aetherion-narration-sequence-')),file=join(directory,'table.sqlite');
 let store=openStore(file),version=0,token:string|undefined;
 const campaign=randomUUID(),player=randomUUID();
 type Packet=Parameters<typeof store.table.handle>[0];
 const packet=(type:string,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:player,turn_id:randomUUID(),state_version:version,seat_token:token,seat_index:1,...extra});
 const view=()=>store.table.project(campaign,player);
 const send=async(req:Packet)=>{const result=await store.table.handle(req);version=view().state_version;return result;};
 const config:Config={heroName:'',archetype:'SPECIALIST',locale:'ru-RU',worldPrompt:'A gate for a public narration sequence test.',setting:'fantasy',tone:'mystery',scope:'campaign',lines:'',veils:'',strictDnd2024:true};
 try{
  const created=await store.table.create(packet('SESSION_CREATE',{player_count:2,table_mode:'shared_device',offline:true,config}));token=created.seat_token;
  assert.equal(view().narration_seq,1);
  await send(packet('SEAT_READY',{hero:{heroName:'Lira',playerRealName:'Narration QA',classId:'wizard',speciesId:'elf',backgroundId:'sage'}}));
  await send(packet('SEAT_READY',{seat_index:2,hero:{heroName:'Aron',playerRealName:'Narration QA Two',classId:'fighter',speciesId:'human',backgroundId:'soldier'}}));
  await send(packet('TABLE_START'));const startingSequence=view().narration_seq!;
  let lastDecision!:Packet;
  for(let i=0;i<18;i++){
   const before=view().narration_seq!;
   await send(packet('TABLE_ACTION',{action:'inspect'}));assert.equal(view().narration_seq,before+1);
   const repeatedAnnouncement=view().gm;
   await send(packet('TABLE_ACTION',{seat_index:2,action:'inspect'}));assert.equal(view().gm,repeatedAnnouncement);assert.equal(view().narration_seq,before+2,'same public text is a new committed event');
   const plans=view().plans!;
   for(const plan of plans){lastDecision=packet('STAKE_CONFIRM',{seat_index:plan.seat as 1|2,proposal_id:plan.id,accept:false});await send(lastDecision);}
   assert.equal(view().narration_seq,before+4);
  }
  const full=view();assert.equal(full.log.length,60);assert.equal(full.narration_seq,startingSequence+72);
  assert.equal((await send(lastDecision)).result,'duplicate');assert.equal(view().narration_seq,full.narration_seq);assert.equal(view().state_version,full.state_version);
  await send(packet('PRIVATE_REVEAL'));assert.equal(view().narration_seq,full.narration_seq);
  await send(packet('SEAT_RESUME',{locale:'en-US',state_version:0}));assert.equal(view().narration_seq,full.narration_seq);assert.equal(view().state_version,full.state_version);
  store.close();store=openStore(file);assert.equal(view().narration_seq,full.narration_seq);
  // Isolated retained legacy fixture: preserve every gameplay/history value and
  // serialize the pre-sequence SharedDevice shape, without touching live data.
  const db=new Database(file);
  const persisted=JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene;
  const {narrationSeq:_newField,...legacyShared}=persisted.shared!;persisted.shared=legacyShared;
  db.prepare('UPDATE campaigns SET state=? WHERE id=?').run(JSON.stringify(persisted),campaign);db.close();
  assert.equal(view().narration_seq,version,'legacy baseline is the persisted campaign version');
  const legacyVersion=version;
  await send(packet('SEAT_RESUME'));assert.equal(version,legacyVersion);assert.equal(view().narration_seq,legacyVersion);
  await send(packet('TABLE_ACTION',{action:'inspect'}));assert.equal(view().narration_seq,legacyVersion+1);
  const legacyPlan=view().plans![0];await send(packet('STAKE_CONFIRM',{proposal_id:legacyPlan.id,accept:false}));assert.equal(view().narration_seq,legacyVersion+2);
  store.close();store=openStore(file);assert.equal(view().narration_seq,legacyVersion+2);assert.equal(view().log.length,60);
  console.log(JSON.stringify({proof:'persisted-public-narration-sequence',database:file,cappedLog:60,publicEmissions:72,legacyBase:legacyVersion,finalSequence:view().narration_seq}));
 }finally{store.close();}
});

test('real WebSocket server preserves public sequence across missed delivery, private reply and server restart',async()=>{
 const {spawn}=await import('node:child_process');
 const {createServer}=await import('node:net');
 const {writeFile}=await import('node:fs/promises');
 const {WebSocket}=await import('ws');
 const directory=mkdtempSync(join(tmpdir(),'aetherion-narration-wire-')),file=join(directory,'table.sqlite');
 const reserve=createServer();await new Promise<void>(resolve=>reserve.listen(0,'127.0.0.1',resolve));const address=reserve.address();assert.ok(address&&typeof address!=='string');const port=address.port;await new Promise<void>(resolve=>reserve.close(()=>resolve()));
 const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
 async function until<T>(check:()=>T,label:string){const end=Date.now()+15000;while(Date.now()<end){const found=check();if(found)return found;await delay(10);}throw new Error('narration_wire_timeout: '+label);}
 let server:ReturnType<typeof spawn>|undefined;
 const sockets:InstanceType<typeof WebSocket>[]=[];
 const campaign=randomUUID(),player=randomUUID();let token:string|undefined;
 type Frame=Record<string,any>;
 async function start(){
  server=spawn(process.execPath,['src/server.ts'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),AETHERION_DB:file,AETHERION_LAN:'0',AETHERION_HOST:'127.0.0.1',AETHERION_WIFI_HOST:'',AETHERION_LLM_URL:'',AETHERION_LLM_MODEL:'',AETHERION_SPEECH_URL:''},stdio:['ignore','pipe','pipe']});
  const child=server;let ready=false;child.stdout!.on('data',data=>{if(String(data).includes('AETHERION http://'))ready=true});
  await until(()=>{assert.equal(child.exitCode,null,'owned isolated server stays alive');return ready;},'server ready');
 }
 async function stop(){if(server&&server.exitCode===null){const child=server;child.kill('SIGTERM');await until(()=>child.exitCode!==null,'owned isolated server stop');}}
 async function connect(){
  const ws=new WebSocket(`ws://127.0.0.1:${port}/play`);sockets.push(ws);const frames:Frame[]=[];
  const client={ws,frames,state:null as Frame|null};
  ws.on('message',data=>{const frame=JSON.parse(String(data));frames.push(frame);if(frame.seat_token)token=frame.seat_token;if(frame.type==='ROOM_SYNC')client.state=frame;});
  await until(()=>frames.some(frame=>frame.type==='HELLO'),'HELLO');return client;
 }
 async function send(client:Awaited<ReturnType<typeof connect>>,type:string,body:Frame={}){
  const turn_id=randomUUID(),before=client.frames.length;
  client.ws.send(JSON.stringify({type,campaign_id:campaign,player_id:player,turn_id,state_version:client.state?.state_version??0,seat_token:token,seat_index:1,...body}));
  const reply=await until(()=>client.frames.slice(before).find(frame=>frame.turn_id===turn_id&&['DRAFT_UPDATED','ROOM_SYNC','PRIVATE_INFO','ERROR'].includes(frame.type)),type);
  assert.notEqual(reply.type,'ERROR',type+' error '+reply.code);return reply;
 }
 try{
  await start();const first=await connect();
  const config={heroName:'',archetype:'SPECIALIST',locale:'ru-RU',worldPrompt:'A gate with a hidden observation for the isolated public-sequence wire proof.',setting:'fantasy',tone:'mystery',scope:'campaign',lines:'',veils:'',strictDnd2024:true};
  await send(first,'SESSION_CREATE',{player_count:1,table_mode:'shared_device',offline:true,config});await until(()=>first.state,'created room');
  await send(first,'SEAT_READY',{hero:{heroName:'Lira',playerRealName:'Wire QA',classId:'wizard',speciesId:'elf',backgroundId:'sage'}});
  await send(first,'TABLE_START');const before=structuredClone(first.state!);first.ws.terminate();
  const other=await connect();await send(other,'SEAT_RESUME');await send(other,'TABLE_ACTION',{action:'inspect'});
  const unseen=structuredClone(other.state!);assert.equal(unseen.narration_seq,before.narration_seq+1);
  const reconnected=await connect();await send(reconnected,'SEAT_RESUME');assert.equal(reconnected.state!.narration_seq,unseen.narration_seq);assert.equal(reconnected.state!.state_version,unseen.state_version);
  const cue=sharedNarration(reconnected.state,before,'ru-RU',{resumed:true,lastNarrationSeq:before.narration_seq});assert.ok(cue.text.includes(unseen.gm));
  await send(reconnected,'SEAT_RESUME');assert.ok(!sharedNarration(reconnected.state,unseen,'ru-RU',{resumed:true,lastNarrationSeq:unseen.narration_seq}).text.includes(unseen.gm));
  const plan=other.state!.plans[0];await send(other,'STAKE_CONFIRM',{proposal_id:plan.id,accept:true});
  const publicSnapshot=structuredClone(other.state!);const privateReply=await send(other,'PRIVATE_REVEAL');assert.equal(privateReply.type,'PRIVATE_INFO');assert.ok(privateReply.observations.length);
  assert.ok(!reconnected.frames.some(frame=>frame.type==='PRIVATE_INFO'),'private reply is delivered only to its requesting socket');
  for(const frame of reconnected.frames.filter(frame=>frame.type==='ROOM_SYNC'))for(const line of privateReply.observations)assert.ok(!JSON.stringify(frame).includes(line));
  reconnected.ws.terminate();other.ws.terminate();await stop();await start();
  const restarted=await connect();await send(restarted,'SEAT_RESUME');const restored=restarted.state!;
  assert.equal(restored.narration_seq,publicSnapshot.narration_seq);assert.equal(restored.state_version,publicSnapshot.state_version);assert.deepEqual(restored.last_public_roll,publicSnapshot.last_public_roll);assert.deepEqual(restored.seats,publicSnapshot.seats);
  assert.ok(!sharedNarration(restored,null,'ru-RU',{resumed:true,lastNarrationSeq:restored.narration_seq}).text.includes(restored.gm));assert.ok(!restarted.frames.some(frame=>frame.type==='PRIVATE_INFO'));
  await writeFile(join(directory,'server-proof.json'),JSON.stringify({status:'pass',boundary:'Actual isolated server/WebSocket/SQLite; no audio output or physical device acceptance.',before:before.narration_seq,missed:unseen.narration_seq,restored:restored.narration_seq,stateVersion:restored.state_version,privateToRequestingSocket:true,restartPreservesPublicSequence:true},null,2));
  console.log(JSON.stringify({proof:'public-narration-wire-and-restart',report:join(directory,'server-proof.json')}));
 }finally{for(const ws of sockets)ws.terminate();await stop();}
});

test('After a locale switch the public reaction voice speaks the same translated choice as the button',()=>{
 for(const locale of ['en-US','ru-RU']){
  for(const [key,args] of [['DeflectAttacksReaction',{Damage:13}],['DeflectRedirectTarget',{TargetName:'Oren',FocusCost:1}]] as const){
   const reactions=[{window_id:'monk-decision',seat:2,options:[{id:'monk',label:'WRONG LANGUAGE',uiKey:key,uiArgs:args},{id:'decline'}]}];
   const cue=sharedNarration(room({reactions}),room(),locale);
   assert.ok(cue.text.includes(tableText(locale,key,args)));
   assert.doesNotMatch(cue.text,/WRONG LANGUAGE/);
  }
 }
});
