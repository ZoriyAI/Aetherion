/** Real four-seat wire proof. Uses only public WebSocket commands and retains its DB.
 * No direct database access, injected combat state, hosted services, or owner service.
 */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID, createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {WebSocket} from 'ws';

const root=fileURLToPath(new URL('../',import.meta.url));
const runId=new Date().toISOString().replaceAll(':','-');
const out=resolve(root,'.local/alpha3/party-proof',runId);
await mkdir(out,{recursive:true,mode:0o700});
const database=resolve(out,'party.sqlite');
const report={schema:'aetherion-party-wire-proof/v1',startedAt:new Date().toISOString(),status:'in_progress',database,assertions:[],steps:[],serverStarts:[],boundaries:['Agent WebSocket proof; physical tablet and owner acceptance are separate.','Only generated QA identities and public protocol commands; retained isolated DB.'],sourceHashes:{}};
for(const name of ['scripts/party-proof.mjs','src/server.ts','src/table-store.ts','src/table-scene.ts','src/table-intent.ts','src/party-combat.ts','src/party-combat-rules.ts','src/party-spells.ts','src/party-spell-effects.ts','src/character-equipment.ts','.local/alpha3/TABLE-WIRE.md']){try{report.sourceHashes[name]=createHash('sha256').update(await readFile(resolve(root,name))).digest('hex');}catch(e){if(e.code!=='ENOENT')throw e;}}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const check=(value,label)=>{assert.ok(value,label);report.assertions.push(label);};
async function until(test,label,ms=5000){const end=Date.now()+ms;while(Date.now()<end){const result=test();if(result)return result;await sleep(20);}throw new Error('Timed out: '+label);}
const reserve=createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));
const url=`ws://127.0.0.1:${port}/play`;
let server,logs='',serverGeneration=0;
const clients=[];
async function start(){
 serverGeneration++;
 server=spawn(process.execPath,['src/server.ts'],{cwd:root,env:{...process.env,PORT:String(port),AETHERION_DB:database,AETHERION_LLM_URL:'',AETHERION_LLM_MODEL:'',AETHERION_SPEECH_URL:''},stdio:['ignore','pipe','pipe']});
 const child=server;let generationLogs='';
 for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{logs+=String(b);generationLogs+=String(b);});
 await until(()=>{if(child.exitCode!==null)throw new Error('Isolated server exited before readiness: '+child.exitCode);return generationLogs.includes('AETHERION http://');},'isolated server readiness',15000);
 report.serverStarts.push({generation:serverGeneration,pid:child.pid,port});
}
async function stop(){if(server&&server.exitCode===null){const child=server;child.kill('SIGTERM');await until(()=>child.exitCode!==null,'owned server shutdown',5000);}}
class Client{
 constructor(label){this.label=label;this.id=randomUUID();this.token=null;this.packets=[];this.state=null;this.error=null;clients.push(this);}
 async connect(){const before=this.packets.length;this.error=null;this.ws=new WebSocket(url);this.ws.on('error',e=>{this.error=e;});this.ws.on('message',b=>{const m=JSON.parse(String(b));this.packets.push(m);if(m.seat_token)this.token=m.seat_token;if(m.type==='ROOM_SYNC')this.state=m;});await until(()=>{if(this.error)throw this.error;return this.packets.slice(before).some(m=>m.type==='HELLO');},this.label+' HELLO');return this;}
 disconnect(){this.ws?.terminate();}
 packet(type,body={},extra={}){return{type,campaign_id:this.campaign,player_id:this.id,turn_id:randomUUID(),state_version:this.state?.state_version??0,...(this.token?{seat_token:this.token}:{}),...body,...extra};}
 async send(packet){const before=this.packets.length;this.ws.send(JSON.stringify(packet));const response=await until(()=>this.packets.slice(before).find(m=>m.turn_id===packet.turn_id&&['ROOM_SYNC','DRAFT_UPDATED','ERROR'].includes(m.type)),this.label+' reply '+packet.type);report.steps.push({client:this.label,command:packet.type,response:response.type,result:response.result??response.code??null,version:response.state_version??null});return response;}
 async command(type,body={},extra={}){return this.send(this.packet(type,body,extra));}
 async ok(type,body={}){const m=await this.command(type,body);assert.notEqual(m.type,'ERROR',this.label+' '+type+' rejected: '+m.code);assert.notEqual(m.result,'stale',type+' stale');return m;}
 async resume(){const n=this.packets.length;await this.connect();await this.ok('SEAT_RESUME');check(this.packets.slice(n).some(m=>m.type==='ROOM_SYNC'),this.label+' receives personalized reconnect state');}
}
const combatPublic=c=>c?{active:c.active,round:c.round,turn:c.turn,phase:c.phase,initiative:c.initiative,participants:c.participants,log:c.log,outcome:c.outcome,window:c.window?{id:c.window.id,trigger:c.window.trigger,eligible:c.window.eligible}:undefined}:undefined;
const publicState=s=>({state_version:s.state_version,phase:s.phase,turn_floor:s.turn_floor,world:s.world,seats:s.seats,gm:s.gm,log:s.log,messages:s.messages,combat:combatPublic(s.combat)});
async function synchronized(group,label){await until(()=>group.every(c=>c.state)&&new Set(group.map(c=>JSON.stringify(publicState(c.state)))).size===1,label);const first=publicState(group[0].state);for(const c of group.slice(1))assert.deepEqual(publicState(c.state),first,label+' projection');check(true,label);}
function noLeaks(group,secret){
 for(const c of group){for(const m of c.packets){const raw=JSON.stringify(m);for(const other of group)if(other!==c&&other.token)assert.ok(!raw.includes(other.token),c.label+' sees no foreign seat token');for(const key of ['server_results_json','seat_tokens','invite_codes','seed'])assert.ok(!Object.hasOwn(m,key),'No server-only '+key);if(!['P1','P4'].includes(c.label))assert.ok(!raw.includes(secret),c.label+' sees no private whisper');}}
 for(const c of group){const s=c.state;check(!JSON.stringify({gm:s.gm,log:s.log,messages:s.messages,seats:s.seats,world:s.world}).includes(secret),c.label+' public projection excludes whisper');if(c.label!=='P1')check(!Object.hasOwn(s,'invite_code'),c.label+' does not receive host invitation credential');}
}
const party=[];
const privateFacts=[];
const secret='qa-private-'+randomUUID();
try{
 await start();
 const campaign=randomUUID();
 for(let i=1;i<=4;i++){const c=await new Client('P'+i).connect();c.campaign=campaign;party.push(c);}
 const host=party[0];
 const created=await host.ok('SESSION_CREATE',{player_count:4,offline:true,...(process.argv.includes('--check-timeout')?{reaction_seconds:120}:{}),config:{worldFirst:true,locale:'ru-RU',setting:'fantasy',worldPrompt:'Четыре героя исследуют закрытую библиотеку затопленного города.',tone:'heroic',scope:'campaign',lines:'',veils:'',strictDnd2024:true,startLevel:5}});
 await until(()=>host.state,'host initial ROOM_SYNC');
 check(host.state.reaction_seconds===(process.argv.includes('--check-timeout')?120:0),'New table uses no reaction timer unless explicitly selected');
 const invitation=created.invite_code??host.state.invite_code;
 check(typeof invitation==='string'&&invitation.length>0,'Host receives usable invitation');
 for(const c of party.slice(1))await c.ok('SEAT_JOIN',{invite_code:invitation});
 await synchronized(party,'All four independent clients receive same joined public table');
 check(party.every(c=>c.token)&&new Set(party.map(c=>c.token)).size===4,'Four distinct private seat credentials issued');
 check(host.state.seats.length===4,'Exactly four seats admitted');
 const outsider=await new Client('outsider').connect();outsider.campaign=randomUUID();
 await outsider.ok('SESSION_CREATE',{player_count:2,offline:true,config:{worldFirst:true,locale:'ru-RU',setting:'fantasy',worldPrompt:'Другая независимая QA кампания.',tone:'heroic',scope:'campaign',strictDnd2024:true}});
 await until(()=>outsider.state,'unrelated campaign state');
 const ownCampaign=outsider.campaign;
 const foreign=await outsider.command('SEAT_RESUME',{}, {campaign_id:campaign,player_id:host.id});
 check(foreign.type==='ERROR','Credential from unrelated campaign cannot resume a party seat');
 assert.equal(outsider.state.campaign_id,ownCampaign);
 const outsiderBefore=outsider.packets.length;
 const extra=await new Client('extra').connect();extra.campaign=campaign;
 check((await extra.command('SEAT_JOIN',{invite_code:invitation})).type==='ERROR','Fifth seat cannot join full table');
 check((await extra.command('SEAT_RESUME',{seat_token:'invalid-qa-credential'})).type==='ERROR','Invalid credential cannot resume party');
 const profiles=[['Кассандра QA','sorcerer','elf','criminal'],['Торн QA','fighter','dwarf','soldier'],['Лира QA','cleric','human','acolyte'],['Бром QA','wizard','gnome','sage']];
 let firstReadyPacket;
 for(let i=0;i<party.length;i++){
  const c=party[i],[heroName,classId,speciesId,backgroundId]=profiles[i];
  const packet=c.packet('SEAT_READY',{hero:{heroName,classId,speciesId,backgroundId}});if(i===0)firstReadyPacket=packet;
  const reply=await c.send(packet);check(reply.type==='ROOM_SYNC'&&reply.result==='ok',c.label+' owns independent valid hero draft');
  await synchronized(party,'Hero '+(i+1)+' readiness broadcast');
 }
 check(party.every((c,i)=>c.state.self_actor?.name===profiles[i][0]&&c.state.self_actor?.classId===profiles[i][1]),'Distinct hero identities and class sheets stay with owners');
 const unchanged=party.map(c=>JSON.stringify(c.state.self_actor));
 const forged=await party[1].command('SEAT_READY',{hero:{heroName:'forged QA',classId:'fighter',speciesId:'human',backgroundId:'soldier'}},{player_id:host.id});
 check(forged.type==='ERROR','Own credential cannot mutate another seat identity');
 for(let i=0;i<party.length;i++)assert.equal(JSON.stringify(party[i].state.self_actor),unchanged[i]);
 const versionBeforeDuplicate=host.state.state_version;
 const duplicate=await host.send(firstReadyPacket);
 check(duplicate.result==='duplicate','Exact repeated mutating packet acknowledged duplicate');
 check(host.state.state_version===versionBeforeDuplicate,'Duplicate packet does not increment version');
 const stale=await host.command('SEAT_READY',{hero:{heroName:'stale QA',classId:'fighter',speciesId:'human',backgroundId:'soldier'}},{state_version:0});
 check(stale.result==='stale'||stale.code==='stale','Fresh turn ID with old state version rejected');
 check((await party[1].command('TABLE_START')).type==='ERROR','Non-host cannot start table');
 await host.ok('TABLE_START');await synchronized(party,'Started table public scene synchronizes');
 check(host.state.phase==='explore','All-ready table enters exploration');
 check(party.some(c=>c.id===host.state.turn_floor),'Exploration spotlight names a seated player');
 const beforeChatVersion=host.state.state_version;
 await party[2].ok('TABLE_SAY',{mode:'ooc',text:'QA обсуждение без расхода ресурсов.'});
 await until(()=>party.every(c=>c.state.messages?.some(m=>m.text==='QA обсуждение без расхода ресурсов.')),'public OOC delivery');
 check(party.every(c=>c.state.state_version===beforeChatVersion),'OOC chat does not spend a gameplay version');
 const marks=party.map(c=>c.packets.length);
 await party[3].ok('TABLE_SAY',{mode:'whisper',target_player_id:host.id,text:secret});
 await until(()=>[host,party[3]].every(c=>c.packets.some(m=>m.type==='PRIVATE_WHISPER'&&m.text===secret)),'private live delivery');
 check(party.slice(1,3).every((c,i)=>!JSON.stringify(c.packets.slice(marks[i+1])).includes(secret)),'Whisper reaches only P1 and P4 live');
 for(const c of party){c.disconnect();await c.resume();}
 check([host,party[3]].every(c=>c.state.whispers.some(w=>w.text===secret)),'Whisper persists for sender and recipient after reconnect');
 check(party.slice(1,3).every(c=>!c.state.whispers.some(w=>w.text===secret)),'Whisper remains absent for other seats after reconnect');
 noLeaks(party,secret);
 let floor=party.find(c=>c.id===host.state.turn_floor),offFloor=party.find(c=>c!==floor);
 check((await offFloor.command('TABLE_PROPOSE',{text:'Я прислушиваюсь за дверью'})).type==='ERROR','Off-floor player cannot resolve exploration intent');
 await floor.ok('FLOOR_PASS',{target_player_id:offFloor.id});await synchronized(party,'Explicit spotlight handoff synchronizes');
 check(host.state.turn_floor===offFloor.id,'Spotlight moves to selected hero');floor=offFloor;
 const beforeStake=JSON.stringify(floor.state.self_actor);
 await floor.ok('TABLE_PROPOSE',{text:'Я прислушиваюсь за дверью'});
 check(!!floor.state.proposal?.stake&&!!floor.state.proposal?.id,'Risky intent states stakes before resolution');
 check(JSON.stringify(floor.state.self_actor)===beforeStake,'Stated stakes do not spend resources');
 await floor.ok('STAKE_CONFIRM',{proposal_id:floor.state.proposal.id,accept:false});
 check(!floor.state.proposal&&JSON.stringify(floor.state.self_actor)===beforeStake,'Declined stakes clear without resource spend');
 floor=party.find(c=>c.id===host.state.turn_floor);
 await floor.ok('TABLE_PROPOSE',{text:'Я прислушиваюсь за дверью'});
 const proposalId=floor.state.proposal?.id;
 check(!!proposalId,'Second risky intent receives own confirmation');
 const confirm=floor.packet('STAKE_CONFIRM',{proposal_id:proposalId,accept:true});
 await floor.send(confirm);check(!floor.state.proposal,'Confirmed risky intent resolves');
 const observation=floor.state.observations?.at(-1);
 check(typeof observation==='string'&&observation.includes('d20'),'Individual perception result is returned in own observations');
 privateFacts.push({owner:floor.id,full:observation,detail:observation.split(/ \/ \d+\. /u).at(-1)});
 const confirmedVersion=floor.state.state_version;
 check((await floor.send(confirm)).result==='duplicate'&&floor.state.state_version===confirmedVersion,'Stake confirmation retry cannot resolve twice');
 await synchronized(party,'Confirmed exploration outcome synchronizes');
 for(const c of party){
  if(c!==floor)check(!(c.state.observations??[]).includes(observation),'Individual check result is hidden from '+c.label);
  check(!JSON.stringify({gm:c.state.gm,log:c.state.log,messages:c.state.messages,world:c.state.world}).includes(privateFacts[0].detail),'Public narration excludes individual observation for '+c.label);
 }
 floor.disconnect();await floor.resume();
 check(floor.state.observations.includes(observation),'Individual observation survives authenticated reconnect');
 check(outsider.packets.length===outsiderBefore,'Unrelated socket receives no campaign broadcasts');
 await combatProof(party);
 if(process.argv.includes('--check-timeout'))await timeoutProof(party);
 noLeaks(party,secret);
 for(const c of party)for(const fact of privateFacts){
  if(c.id!==fact.owner)check(c.packets.every(m=>!JSON.stringify(m).includes(fact.full)&&!JSON.stringify(m).includes(fact.detail)),'Private observation never leaks live, reconnect or restart to '+c.label);
  else check(c.state.observations.includes(fact.full),'Owner observation persists through combat and server restart');
 }
 check(outsider.packets.length===outsiderBefore,'Campaign isolation holds through combat and restart');
 report.sourceHashesAfter={};for(const name of Object.keys(report.sourceHashes))report.sourceHashesAfter[name]=createHash('sha256').update(await readFile(resolve(root,name))).digest('hex');
 check(JSON.stringify(report.sourceHashesAfter)===JSON.stringify(report.sourceHashes),'Server and protocol sources stay unchanged across isolated proof');
 report.status='pass';
}catch(error){report.status='failed';report.failure={name:error.name,message:error.message};process.exitCode=1;
}finally{
 for(const c of clients)c.disconnect();
 try{await stop();}catch(error){report.status='failed';report.shutdownError=error.message;process.exitCode=1;}
 // The server emits readiness only; credentials and private QA payloads never enter evidence JSON.
 report.finishedAt=new Date().toISOString();report.clients=party.map(c=>({label:c.label,frames:c.packets.length,version:c.state?.state_version,phase:c.state?.phase,hero:c.state?.self_actor?.name,classId:c.state?.self_actor?.classId}));
 await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
 let safeLogs=logs.replaceAll(secret,'[private-qa-redacted]');for(const c of clients)if(c.token)safeLogs=safeLogs.replaceAll(c.token,'[seat-credential-redacted]');
 await writeFile(resolve(out,'server.log'),safeLogs,{mode:0o600});
 console.log(JSON.stringify({status:report.status,assertions:report.assertions.length,evidence:resolve(out,'report.json'),failure:report.failure??null}));
}

async function combatProof(group){
 const floor=group.find(c=>c.id===group[0].state.turn_floor);
 check(floor.state.actions.some(a=>a.id==='encounter'),'Combat begins from exposed real encounter action');
 await floor.ok('TABLE_ACTION',{action:'encounter'});await synchronized(group,'Initial combat and initiative synchronize');
 const battle=()=>group[0].state.combat;
 check(group.every(c=>c.state.phase==='combat'&&c.state.combat),'All clients receive actual combat projection');
 const order=battle().initiative;
 check(order.length>=6&&new Set(order.map(i=>i.actorId)).size===order.length&&group.every(c=>order.some(i=>i.actorId===c.id)),'Initiative contains four unique heroes and actual opponents');
 check(order.every((i,n)=>Number.isInteger(i.total)&&(n===0||order[n-1].total>=i.total)),'Initiative rolls are ordered by server totals');
 report.initiative=order.map(i=>({name:i.name,total:i.total}));
 for(const c of group){
  const v=c.state.combat;
  check(v.participants.filter(p=>p.side==='enemy').every(p=>!Object.hasOwn(p,'hp')&&!Object.hasOwn(p,'maxHp')&&!Object.hasOwn(p,'ac')),'Enemy combat numbers remain hidden for '+c.label);
 }
 const used=new Set(),readiedOnTurn=new Set();let restarted=false,declined=false,duplicateChecked=false,closedChecked=false,staleChecked=false,ownershipChecked=false;
 const resources=c=>structuredClone(c.state.combat.self.slots);
 const totalSlots=s=>s.standard.reduce((sum,n)=>sum+n,0)+(s.pact?.remaining??0);
 // A nested Counterspell can stop Shield or another Counterspell. The
 // reaction is used on declaration, while slot payment waits for resolution.
 const pendingPayments=new Map();
 const verifyPayments=()=>{
  for(const [client,{windowId,choice,before}] of pendingPayments){
   const receipt=client.state.combat.self.reactionSpell;
   assert.equal(receipt?.windowId,windowId,'Receipt belongs to the deciding seat and window');
   assert.equal(receipt.spellId,choice);
   const spent=totalSlots(before)-totalSlots(resources(client));
   if(receipt.outcome==='pending'){assert.equal(spent,0,'No payment before resolution');continue;}
   check(['resolved','countered','lost'].includes(receipt.outcome),choice+' has a final result');
   check(spent===(receipt.outcome==='resolved'?1:0),choice+' '+receipt.outcome+' spends the correct number of slots');
   if(!spent)assert.deepEqual(resources(client),before,'Interrupted cast retains the exact slot pool');
   pendingPayments.delete(client);
  }
 };
 const windowOf=c=>c.state.window??c.state.combat?.window;
 for(let step=0;step<120;step++){
  await synchronized(group,'Combat state sync '+step);
  const current=battle(),window=windowOf(group[0]);
  if(window){
   check(current.phase==='reaction_window'&&current.active===null&&group[0].state.turn_floor===null,'Reaction pauses the active turn for every client');
   report.reactionTriggers??=[];if(!report.reactionTriggers.includes(window.trigger))report.reactionTriggers.push(window.trigger);
   const windowId=window.id;
   let eligible=group.filter(c=>windowOf(c)?.id===windowId&&(windowOf(c).options??[]).some(o=>o.id==='decline'));
   check(eligible.length>0,'Genuine '+window.trigger+' window exposes eligible participant');
   if(!restarted){
    if(!process.argv.includes('--check-timeout')){
     check(group.every(c=>c.state.window?.expires_at_ms===undefined),'Untimed reaction has no deadline on any player device');
     const pending=group.map(c=>JSON.stringify(publicState(c.state)));await sleep(250);
     check(group.every((c,i)=>JSON.stringify(publicState(c.state))===pending[i]),'Untimed reaction waits for a player decision without advancing combat');
    }
    const before=group.map(c=>({version:c.state.state_version,public:publicState(c.state),self:structuredClone(c.state.combat.self),window:structuredClone(windowOf(c))}));
    for(const c of group)c.disconnect();await stop();await start();for(const c of group)await c.resume();
    for(let i=0;i<group.length;i++){
     assert.equal(group[i].state.state_version,before[i].version,'Restart keeps version');
     assert.deepEqual(publicState(group[i].state),before[i].public,'Restart keeps initiative and interrupted action');
     assert.deepEqual(group[i].state.combat.self,before[i].self,'Restart keeps own combat resources');
     assert.deepEqual(windowOf(group[i]),before[i].window,'Restart keeps exact reaction window');
    }
    check(true,'Actual in-flight combat reaction, initiative and resources survive server restart');restarted=true;
    noLeaks(group,secret);
    eligible=group.filter(c=>windowOf(c)?.id===windowId&&(windowOf(c).options??[]).some(o=>o.id==='decline'));
   }
   if(!staleChecked){
    const c=eligible[0],before=resources(c),version=c.state.state_version;
    const stale=await c.command('REACTION_DECISION',{window_id:windowId,decision:'decline'},{state_version:Math.max(0,version-1)});
    check(stale.result==='stale'||stale.code==='stale','Stale reaction packet is rejected before resolution');
    assert.deepEqual(resources(c),before);check(c.state.state_version===version,'Rejected stale reaction leaves version and slots intact');staleChecked=true;
   }
   const forceDecline=!declined,beforeDecline=eligible.map(c=>({c,slots:resources(c)}));
   for(const c of eligible){
    await synchronized(group,'Reaction participant receives latest version');
    if(windowOf(c)?.id!==windowId)continue;
    const options=(windowOf(c).options??[]).filter(o=>o.id!=='decline');
    const offered=!forceDecline?options.find(o=>!used.has(o.id)):null;
    const choice=offered?.id??'decline';
    const before=resources(c),packet=c.packet('REACTION_DECISION',{window_id:windowId,decision:choice==='decline'?'decline':'use',...(choice==='decline'?{}:{action_id:choice})});
    const reply=await c.send(packet);check(reply.type==='ROOM_SYNC'&&reply.result==='ok',c.label+' resolves legal reaction '+choice);
    if(choice!=='decline'){
     used.add(choice);
     if(['shield','counterspell'].includes(choice)){
      assert.ok(!pendingPayments.has(c),'Prior reaction resolved before this seat casts again');
      pendingPayments.set(c,{windowId,choice,before});
     }
     else check(totalSlots(before)===totalSlots(resources(c)),choice+' consumes no spell slot');
    }
    if(!duplicateChecked){
     const after=resources(c),version=c.state.state_version;
     const retry=await c.send(packet);check(retry.result==='duplicate','Reaction retransmission acknowledges duplicate');
     assert.deepEqual(resources(c),after);check(c.state.state_version===version,'Duplicate reaction cannot double-spend resources or advance combat');duplicateChecked=true;
    }
   }
   if(forceDecline){for(const {c,slots}of beforeDecline)assert.deepEqual(resources(c),slots,'Decline keeps owned slots');check(true,'Declining a genuine reaction window preserves every owned spell slot');declined=true;}
   await synchronized(group,'Resolved reaction broadcast');
   if(!closedChecked&&windowOf(group[0])?.id!==windowId){
    const c=eligible[0],before=resources(c),version=c.state.state_version;
    const late=await c.command('REACTION_DECISION',{window_id:windowId,decision:'use',action_id:'shield'});
    check(late.type==='ERROR'&&late.code==='window_closed','Fresh packet for closed reaction window is rejected');
    assert.deepEqual(resources(c),before);check(c.state.state_version===version,'Late closed-window packet preserves version and slots');closedChecked=true;
   }
  }else{
   const active=group.find(c=>c.id===current.active);
   check(!!active,'Active combat turn belongs to an actual connected hero');
   check(group[0].state.turn_floor===active.id,'Combat floor follows the server initiative owner');
   if(!ownershipChecked){
    const other=group.find(c=>c!==active),version=other.state.state_version;
    check((await other.command('TABLE_ACTION',{action:'end-turn'})).type==='ERROR','Nonactive hero cannot end another hero combat turn');
    check(other.state.state_version===version,'Wrong-owner combat action does not advance state');ownershipChecked=true;
   }
   const actions=active.state.actions??current.actions;
   const readyKey=active.id+':'+current.turn;
   const ready=!used.has('ready')&&!readiedOnTurn.has(readyKey)?actions.find(a=>a.id==='ready:spell:npc-mage'):null;
   // Finish both genuine spell reactions before occupying the caster's free hand.
   // The wizard owns a dagger; the fighter's greatsword never grants a spare one.
   const draw=used.has('shield')&&used.has('counterspell')&&!used.has('ready')&&active.state.combat.self.classId==='wizard'?actions.find(a=>a.id==='draw-weapon'):null;
   const action=ready?.id??draw?.id??actions.find(a=>a.id==='end-turn')?.id;
   check(!!action,'Active hero receives a legal structured combat action');
   if(ready)readiedOnTurn.add(readyKey);
   await active.ok('TABLE_ACTION',{action});
  }
  await synchronized(group,'Reaction slot synchronization '+step);verifyPayments();
  if(pendingPayments.size===0&&restarted&&declined&&duplicateChecked&&staleChecked&&closedChecked&&ownershipChecked&&['shield','counterspell','ready','opportunity'].every(id=>used.has(id)))break;
  check(!battle().outcome,'Combat remains live until required real reaction proofs execute');
 }
 check(restarted&&declined&&duplicateChecked&&staleChecked&&closedChecked&&ownershipChecked,'Combat restart, decline, ownership and packet-race gates completed');
 check(['shield','counterspell','ready','opportunity'].every(id=>used.has(id)),'Real Shield, Counterspell, Ready and Opportunity Attack reactions all executed');
 assert.equal(pendingPayments.size,0,'All committed reaction spells reached a final result');
 report.reactionsUsed=[...used];
 for(const c of group){c.disconnect();await c.resume();}
 await synchronized(group,'Combat remains synchronized after final four-client reconnect');
}

async function timeoutProof(group){
 const windowOf=c=>c.state.window??c.state.combat?.window;
 for(let step=0;step<24&&!windowOf(group[0]);step++){
  await synchronized(group,'Seeking real timeout window '+step);
  const active=group.find(c=>c.id===group[0].state.combat.active);
  check(!!active&&active.state.actions.some(a=>a.id==='end-turn'),'Real initiative advances to next reaction for timeout proof');
  await active.ok('TABLE_ACTION',{action:'end-turn'});
 }
 await synchronized(group,'Timeout window broadcast');
 const window=windowOf(group[0]);check(!!window,'Real pending reaction available for timeout');
 const entitled=group.find(c=>c.state.window?.id===window.id&&c.state.window.expires_at_ms);
 check(!!entitled,'Pending reaction exposes persisted deadline to eligible seat');
 const deadline=entitled.state.window.expires_at_ms,started=Date.now(),version=group[0].state.state_version;
 const before=group.map(c=>structuredClone(c.state.combat.self.slots));
 check(deadline>started&&deadline-started<=121000,'Server owns real bounded reaction deadline');
 console.log(JSON.stringify({stage:'waiting-for-real-deadline',evidence:resolve(out,'report.json'),remaining_ms:deadline-started}));
 await until(()=>group.every(c=>c.state.state_version>version&&windowOf(c)?.id!==window.id),'automatic server reaction deadline',deadline-started+10000);
 await synchronized(group,'Automatic deadline result broadcasts to four clients');
 for(let i=0;i<group.length;i++)assert.deepEqual(group[i].state.combat.self.slots,before[i],'Timeout declines without owned spell slot spend');
 check(true,'Real 120-second deadline advances combat without client command or resource spend');
 report.timeoutProof={elapsed_ms:Date.now()-started,deadline_ms:deadline-started,versionBefore:version,versionAfter:group[0].state.state_version};
}
