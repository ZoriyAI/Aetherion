import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import Database from 'better-sqlite3';
import {openStore} from '../src/store.ts';
import type {Scene} from '../src/table-scene.ts';
import {verifySrdEncounter} from '../src/party-encounter.ts';

for(const mode of ['shared_device','multi_device'] as const)for(const locale of ['ru-RU','en-US'] as const)
test(`${mode} ${locale}: four real seats travel, declare an SRD encounter, attack by public name, hand off and reopen SQLite`,async()=>{
 const dir=mkdtempSync(join(tmpdir(),'aetherion-srd-encounter-table-')),file=join(dir,'table.sqlite');
 let store=openStore(file),version=0;
 const campaign=randomUUID(),players:string[]=Array.from({length:4},()=>randomUUID()),tokens:string[]=[];
 type Packet=Parameters<typeof store.table.handle>[0];
 const packet=(type:string,seat=0,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat],seat_token:mode==='shared_device'?tokens[0]:tokens[seat],turn_id:randomUUID(),state_version:version,...(mode==='shared_device'&&type!=='SEAT_RESUME'?{seat_index:seat+1 as 1|2|3|4}:{}),...extra});
 const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene;}finally{db.close();}};
 const send=async(type:string,seat=0,extra:Partial<Packet>={})=>{const request=packet(type,seat,extra),result=await store.table.handle(request);version=store.table.project(campaign,players[0]).state_version;assert.equal(result.result,'ok',`${type}: ${JSON.stringify(result)}`);return request;};
 const view=(seat=0)=>store.table.project(campaign,mode==='shared_device'?players[0]:players[seat]);
 const activeSeat=()=>{const index=players.indexOf(read().floor);assert.ok(index>=0,'the active floor belongs to one of the four seated actors');return index;};
 async function settlePlan(seat:number,expected:string){
  const s=read(),pending=s.shared?.plans.find(p=>p.seat===seat+1)??s.proposal;
  if(pending){assert.equal(pending.action,expected);return send('STAKE_CONFIRM',seat,{proposal_id:pending.id,accept:true});}
 }
 async function action(command:string,seat=activeSeat()){
  const request=await send('TABLE_ACTION',seat,{action:command});return await settlePlan(seat,command)??request;
 }
 async function declineWindows(){
  for(let i=0;i<30&&read().combat?.window;i++){
   const w=read().combat!.window!,seat=players.indexOf(w.eligible[0]);assert.ok(seat>=0);
   await send('TABLE_REACT',seat,{window_id:w.id,action:'decline'});
  }
  assert.equal(read().combat?.window,undefined,'every optional reaction was resolved through the authenticated store');
 }
 function assertPublic(){
  const internal=read(),combat=internal.combat!;assert.ok(combat?.srdEncounter);
  const enemies=Object.values(combat.state.actors).filter(a=>a.side==='enemy'),ids=enemies.map(a=>a.id).sort();
  assert.ok(ids.length>0);assert.ok(ids.every(id=>/^npc-srd-\d+$/.test(id)));assert.ok(!Object.hasOwn(combat.state.actors,'npc-guard'));assert.ok(!Object.hasOwn(combat.state.actors,'npc-mage'));
  assert.deepEqual(verifySrdEncounter(combat,internal.actors),combat.srdEncounter);
  for(let seat=0;seat<4;seat++){
   const publicView=view(seat),publicCombat=publicView.combat!;assert.ok(publicCombat);
   const publicEnemies=publicCombat.participants.filter(p=>p.side==='enemy');assert.deepEqual(publicEnemies.map(p=>p.id).sort(),ids);
   assert.deepEqual(Object.values(publicCombat.tacticalScene.tokens).filter(t=>t.side==='enemy').map(t=>t.id).sort(),ids);
   for(const enemy of publicEnemies){
    assert.equal(enemy.name,combat.profiles[enemy.id].name);assert.equal(publicCombat.tacticalScene.tokens[enemy.id].name,enemy.name);
    for(const key of ['hp','maxHp','ac','abilities','savingThrows','xp','cr','source','provenance','damageDice','weapon','traits'])assert.equal(Object.hasOwn(enemy,key),false,`enemy ${enemy.id} must not expose ${key}`);
    for(const key of ['hp','maxHp','ac','abilities','savingThrows','xp','cr','source','provenance'])assert.equal(Object.hasOwn(publicCombat.tacticalScene.tokens[enemy.id],key),false,`token ${enemy.id} must not expose ${key}`);
   }
   const json=JSON.stringify(publicView);
   for(const key of ['srdEncounter','monsterAmmunition','monsters','profiles','reviewContentSha256','pdfSha256','savingThrows']){
    if(key==='savingThrows'&&mode==='multi_device')continue; // The recipient's own sheet remains authorized.
    assert.ok(!json.includes(`"${key}":`),`ROOM_SYNC must not expose ${key}`);
   }
   assert.ok(!json.includes('npc-guard'));assert.ok(!json.includes('npc-mage'));
   assert.doesNotMatch(JSON.stringify([publicView.gm,publicView.log,publicCombat.log]),/(?:\bDC\b|\bAC\b|СЛ|КД)\s*[:=]?\s*\d+/iu);
   const node=internal.campaign!.graph.nodes.find(n=>n.id===internal.campaign!.current)!;
   for(const secret of [node.secret.ru,node.secret.en])if(secret.length>12)assert.ok(!json.includes(secret),'unrevealed location secret remains private');
   const roll=publicCombat.lastRoll;if(roll&&(mode==='shared_device'||roll.actorId!==players[seat])){assert.equal(Object.hasOwn(roll,'bonus'),false);assert.equal(Object.hasOwn(roll,'total'),false);}
   if(mode==='shared_device')assert.equal(publicCombat.self,undefined);
  }
 }
 try{
  const created=await store.table.create(packet('SESSION_CREATE',0,{offline:true,player_count:4,table_mode:mode,config:{heroName:'',archetype:'STRIKER',locale,setting:'fantasy',tone:'heroic',worldPrompt:locale==='ru-RU'?'Фэнтезийный пограничный город, старые дороги и местный дозор':'A fantasy frontier town, old roads and the local watch',scope:'campaign',lines:'',veils:'',strictDnd2024:true,startLevel:3}}));
  tokens[0]=created.seat_token;
  if(mode==='multi_device')for(let seat=1;seat<4;seat++){
   const result=await store.table.handle(packet('SEAT_JOIN',seat,{invite_code:created.invite_code,locale}));assert.ok(result.seat_token);tokens[seat]=result.seat_token;version=store.table.project(campaign,players[0]).state_version;
  }else store.table.project(campaign,players[0]).seats.forEach((s,index)=>{players[index]=s.player_id;});
  for(let seat=0;seat<4;seat++)await send('SEAT_READY',seat,{hero:{heroName:['North','South','East','West'][seat],playerRealName:'QA '+seat,classId:'fighter',speciesId:'human',backgroundId:'soldier'}});
  await send('TABLE_START');const initial=read(),from=initial.campaign!.current,node=initial.campaign!.graph.nodes.find(n=>n.id===from)!,destination=node.links[0];assert.ok(destination);
  assert.equal(Object.keys(initial.actors).length,4);assert.ok(Object.values(initial.actors).every(a=>a.config.strictDnd2024===true&&a.pilot!.sheet.totalLevel===3));
  await action('travel:'+destination);const traveled=read();assert.equal(traveled.campaign!.current,destination);assert.notEqual(destination,from);assert.ok(Object.values(traveled.actors).every(a=>a.node===destination));
  const seat=activeSeat(),declaration=locale==='ru-RU'?'Вступаю в бой':'I roll initiative';await send('TABLE_PROPOSE',seat,{text:declaration,intent_mode:'declaration'});await settlePlan(seat,'encounter');
  await declineWindows();assert.equal(read().phase,'combat');assertPublic();
  // Use only ordinary legal movement/actions offered by the actual store.
  for(let step=0;step<8&&!view(activeSeat()).combat!.actions.some(a=>a.id.startsWith('attack:npc-srd-'));step++){
   const choices=view(activeSeat()).combat!.actions,movement=choices.find(a=>a.id==='move:5');assert.ok(movement,'an ordinary offered movement must bring a fighter into range');await action(movement.id);await declineWindows();
  }
  const actor=activeSeat(),beforeAttack=read(),publicCombat=view(actor).combat!,offered=publicCombat.actions.find(a=>a.id.startsWith('attack:npc-srd-'));assert.ok(offered,'fighter has a real offered SRD target');
  const target=publicCombat.participants.find(p=>p.id===offered.id.slice('attack:'.length))!;assert.ok(target);
  const attack=await send('TABLE_PROPOSE',actor,{text:locale==='ru-RU'?`Атакую ${target.name}`:`I attack ${target.name}`,intent_mode:'declaration'});
  const attacked=read();assert.equal(attacked.shared?.plans.length??0,0);assert.equal(attacked.proposal,undefined);assert.equal(attacked.combat!.state.ledger.attacksMade,beforeAttack.combat!.state.ledger.attacksMade+1,'unambiguous named attack executes without another confirmation');
  await declineWindows();assertPublic();
  const beforeEnd=read(),previous=beforeEnd.floor,turn=beforeEnd.combat!.state.turn;
  await send('TABLE_PROPOSE',activeSeat(),{text:locale==='ru-RU'?'Завершаю ход':'I end my turn',intent_mode:'declaration'});await declineWindows();
  const handed=read();assert.ok(handed.combat!.state.turn>turn);assert.notEqual(handed.floor,previous,'turn is handed to another seated hero');assert.ok(players.includes(handed.floor));assertPublic();
  const saved=JSON.stringify(handed),projection=JSON.stringify(view(activeSeat()).combat);store.close();store=openStore(file);
  assert.equal(JSON.stringify(read()),saved,'authoritative rules and initiative survive the closed database');
  await send('SEAT_RESUME',activeSeat());assert.equal(JSON.stringify(read()),saved);assert.equal(JSON.stringify(view(activeSeat()).combat),projection,'reopened public tokens, names and turn are identical');
  assert.equal((await store.table.handle(attack)).result,'duplicate');assert.equal(JSON.stringify(read()),saved,'duplicate declared attack after reopen cannot spend or roll again');assertPublic();
  writeFileSync(join(dir,'report.json'),JSON.stringify({status:'pass',mode,locale,players:4,startLevel:3,from,destination,publicEnemies:view().combat!.participants.filter(p=>p.side==='enemy'),attackTarget:{id:target.id,name:target.name},turnBefore:turn,turnAfter:handed.combat!.state.turn,activeBefore:previous,activeAfter:handed.floor,workflow:'real SQLite SESSION_CREATE, four SEAT_READY, TABLE_START, travel, spoken encounter+confirmation, named attack, spoken end-turn, close/reopen, authenticated SEAT_RESUME, duplicate replay',boundary:'Real store and persistent database. WebSocket transport, rendered browser, speech, physical phone and owner acceptance were not exercised.'},null,2));
  console.log('Retained four-seat SRD encounter evidence: '+dir);
 }finally{store.close();}
});
