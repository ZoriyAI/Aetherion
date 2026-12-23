/** Real shared-device proof: one WebSocket controller, 1..4 seats, retained DB.
 * All gameplay goes through the actual server protocol. No state/DB injection.
 */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {WebSocket} from 'ws';

const root=fileURLToPath(new URL('../',import.meta.url));
const out=resolve(root,'.local/alpha3/shared-proof',new Date().toISOString().replaceAll(':','-'));
await mkdir(out,{recursive:true,mode:0o700});
const report={schema:'aetherion-shared-device-proof/v1',startedAt:new Date().toISOString(),status:'in_progress',database:resolve(out,'shared.sqlite'),cases:[],serverStarts:[],sourceHashes:{},boundaries:['Agent single-device WebSocket proof; PTT, physical phone, rendered curtain and human acceptance are separate.','Only generated QA identities; isolated retained DB and owned ephemeral server.']};
const sources=['scripts/shared-proof.mjs','src/server.ts','src/store.ts','src/table-store.ts','src/table-scene.ts','src/table-intent.ts','src/shared-device.ts','engine/shared_phone_table_orchestrator_v16.ts','src/party-combat.ts','src/party-combat-rules.ts','.local/alpha3/SHARED-WIRE.md'];
async function hashes(){const values={};for(const name of sources){try{values[name]=createHash('sha256').update(await readFile(resolve(root,name))).digest('hex');}catch(e){if(e.code!=='ENOENT')throw e;}}return values;}
report.sourceHashes=await hashes();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,ms=6000){const deadline=Date.now()+ms;while(Date.now()<deadline){const value=fn();if(value)return value;await sleep(20);}throw new Error('Timed out: '+label);}
const reserve=createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));
let server,logs='',current,client;
const tokens=[];
const privateValues=[];
const check=(condition,label)=>{assert.ok(condition,label);current.assertions.push(label);};
async function start(){
 server=spawn(process.execPath,['src/server.ts'],{cwd:root,env:{...process.env,PORT:String(port),AETHERION_DB:report.database,AETHERION_LLM_URL:'',AETHERION_LLM_MODEL:'',AETHERION_SPEECH_URL:''},stdio:['ignore','pipe','pipe']});
 const child=server;let ownLogs='';for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{ownLogs+=String(b);logs+=String(b);});
 await until(()=>{if(child.exitCode!==null)throw new Error('Isolated server exited before readiness: '+child.exitCode);return ownLogs.includes('AETHERION http://');},'isolated shared server ready',15000);
 report.serverStarts.push({pid:child.pid,port});
}
async function stop(){if(server?.exitCode===null){const child=server;child.kill('SIGTERM');await until(()=>child.exitCode!==null,'owned shared server shutdown',6000);}}
class SharedClient{
 constructor(){this.player=randomUUID();this.campaign=randomUUID();this.token=null;this.frames=[];this.state=null;this.failure=null;}
 async connect(){const offset=this.frames.length;this.failure=null;this.ws=new WebSocket(`ws://127.0.0.1:${port}/play`);this.ws.on('error',e=>{this.failure=e;});this.ws.on('message',data=>{const m=JSON.parse(String(data));this.frames.push(m);if(m.seat_token){this.token=m.seat_token;tokens.push(m.seat_token);}if(m.type==='ROOM_SYNC')this.state=m;});await until(()=>{if(this.failure)throw this.failure;return this.frames.slice(offset).some(m=>m.type==='HELLO');},'single shared socket HELLO');}
 disconnect(){this.ws?.terminate();}
 packet(type,body={},extra={}){return{type,campaign_id:this.campaign,player_id:this.player,turn_id:randomUUID(),state_version:this.state?.state_version??0,...(this.token?{seat_token:this.token}:{}),...body,...extra};}
 async send(packet){const before=this.frames.length,proposalAction=this.state?.plans?.find(p=>p.id===packet.proposal_id)?.action;this.ws.send(JSON.stringify(packet));const response=await until(()=>this.frames.slice(before).find(m=>m.turn_id===packet.turn_id&&['ROOM_SYNC','DRAFT_UPDATED','PRIVATE_INFO','ERROR'].includes(m.type)),packet.type+' reply');current.steps.push({command:packet.type,seat:packet.seat_index??null,action:packet.action??proposalAction??null,decision:packet.decision??packet.accept??null,response:response.type,result:response.result??response.code??null,version:response.state_version??null});return response;}
 async command(type,body={},extra={}){return this.send(this.packet(type,body,extra));}
 async ok(type,body={}){const m=await this.command(type,body);assert.notEqual(m.type,'ERROR',type+' rejected: '+m.code);assert.notEqual(m.result,'stale',type+' unexpectedly stale');return m;}
 async resume(){await this.connect();const before=this.frames.length;await this.ok('SEAT_RESUME');check(!this.frames.slice(before).some(m=>m.type==='PRIVATE_INFO'),'Resume does not replay a revealed private curtain');}
}
function publicRoom(room){const {turn_id,result,seat_token,...value}=room;return value;}
function forbiddenPublic(value){
 if(!value||typeof value!=='object')return false;
 const forbidden=new Set(['seat_token','credential','credentials','invite_code','invite','observations','privateRoutes','seed','server_results_json']);
 return Object.entries(value).some(([key,item])=>key==='observations'&&Array.isArray(item)&&item.length===0?false:forbidden.has(key)||forbiddenPublic(item));
}
function curtainSafe(c,privateInfo=[]){
 const rooms=c.frames.filter(m=>m.type==='ROOM_SYNC');
 for(const room of rooms){check(!forbiddenPublic(room),'Common room omits secret payload and credentials');for(const token of tokens)assert.ok(!JSON.stringify(room).includes(token),'Device credential never enters common room');for(const info of privateInfo){const raw=JSON.stringify(room);assert.ok(!raw.includes(info.full)&&!raw.includes(info.detail),'Private observation never enters common room');}}
 check(true,'Every common snapshot keeps curtain payload hidden');
}
const heroes=[
 {playerRealName:'Аня QA',heroName:'Кассандра QA',classId:'wizard',speciesId:'elf',backgroundId:'sage'},
 {playerRealName:'Борис QA',heroName:'Торн QA',classId:'fighter',speciesId:'dwarf',backgroundId:'soldier'},
 {playerRealName:'Вера QA',heroName:'Лира QA',classId:'cleric',speciesId:'human',backgroundId:'acolyte'},
 {playerRealName:'Глеб QA',heroName:'Бром QA',classId:'sorcerer',speciesId:'gnome',backgroundId:'criminal'}
];
const readyIdentity=room=>room.seats.map(s=>({seat_index:s.seat_index,hero_name:s.hero_name,class_id:s.class_id,species_id:s.species_id,background_id:s.background_id,player_name:s.player_name,hp:s.hp,max_hp:s.max_hp,ac:s.ac}));
function planFor(c,seat,action){return c.state.plans.find(p=>p.seat===seat&&(!action||p.action===action));}
async function confirm(c,seat,plan,accept=true){check(!!plan,'Seat '+seat+' has explicit pending plan');const packet=c.packet('STAKE_CONFIRM',{seat_index:seat,proposal_id:plan.id,accept});const reply=await c.send(packet);check(reply.type==='ROOM_SYNC'&&reply.result==='ok','Seat '+seat+' confirms own plan '+accept);return packet;}
async function seatAction(c,seat,action){await c.ok('TABLE_ACTION',{seat_index:seat,action});const plan=planFor(c,seat,action);if(plan)await confirm(c,seat,plan);}

async function scenario(count){
 current={count,status:'in_progress',settings:{table_mode:'shared_device',setting:'noir',strictDnd2024:true,startLevel:5,classes:heroes.slice(0,count).map(h=>h.classId)},assertions:[],steps:[]};report.cases.push(current);
 const c=new SharedClient();client=c;current.campaign_id=c.campaign;await c.connect();
 const created=await c.ok('SESSION_CREATE',{table_mode:'shared_device',player_count:count,offline:true,config:{worldFirst:true,locale:'ru-RU',setting:'noir',worldPrompt:'Детективный город под дождём, тайная библиотека и люди за закрытым шлюзом.',tone:'mystery',scope:'campaign',lines:'',veils:'',strictDnd2024:true,startLevel:5}});
 check(created.type==='DRAFT_UPDATED'&&!!c.token,'Single shared device receives initial controller credential');
 check(!created.invite_code,'Shared device has no invitation flow');
 await until(()=>c.state,'shared initial common room');
 check(c.state.reaction_seconds===0,'New shared table defaults to waiting without a reaction timer');
 check(c.state.seats.length===count&&c.state.player_count===count,'Exactly '+count+' shared seats created without joins');
 check(c.state.seats[0].player_id===c.player,'Host identity belongs to first shared seat');
 check(new Set(c.state.seats.map(s=>s.player_id)).size===count,'Shared seats have independent actor identities');
 check(new Set(c.state.seats.map(s=>s.color)).size===count,'Each shared seat has distinct assigned color');
 const authenticatedVersion=c.state.state_version;
 check((await c.command('SEAT_RESUME',{}, {seat_token:'invalid-qa-controller'})).type==='ERROR','Invalid device credential cannot resume shared table');
 check(c.state.state_version===authenticatedVersion,'Rejected controller credential leaves common state intact');
 check(c.state.world.setting==='noir'&&c.state.strictDnd2024===true,'Noir world and strict rules survive common projection');
 check(c.state.world.classes.length===12&&c.state.world.species.length===10&&c.state.world.backgrounds.length===16,'World roster retains complete canonical choices');
 for(let seat=1;seat<=count;seat++)await c.ok('SEAT_READY',{seat_index:seat,hero:heroes[seat-1]});
 check(c.state.seats.every((s,i)=>s.ready&&s.hero_name===heroes[i].heroName&&s.class_id===heroes[i].classId&&s.player_name===heroes[i].playerRealName),'Real names, hero names and distinct class ownership persist per shared seat');
 const before=readyIdentity(c.state);
 const revised={...heroes[count-1],heroName:heroes[count-1].heroName+' II'};
 await c.ok('SEAT_READY',{seat_index:count,hero:revised});
 check(c.state.seats[count-1].hero_name===revised.heroName,'Lobby edit updates selected shared hero');
 for(let i=0;i<count-1;i++)assert.deepEqual(readyIdentity(c.state)[i],before[i],'Other seat survives hero edit');
 const afterEdit=readyIdentity(c.state),invalid=await c.command('SEAT_READY',{seat_index:count+1,hero:heroes[0]});
 check(invalid.type==='ERROR','Out-of-range acting seat is rejected');assert.deepEqual(readyIdentity(c.state),afterEdit);
 await c.ok('TABLE_START',{seat_index:1});check(c.state.phase==='explore','Shared table starts after every hero is ready');
 const baseline=readyIdentity(c.state),listener=count>1?2:1;
 if(count>1)await c.ok('TABLE_PROPOSE',{seat_index:1,text:'Я выбиваю дверь'});
 await c.ok('TABLE_PROPOSE',{seat_index:listener,text:'Я прислушиваюсь к голосам за дверью'});
 if(count>2)await c.ok('TABLE_PROPOSE',{seat_index:3,text:'Я крадусь незаметно'});
 check(c.state.plans.length===(count>2?3:count),'One shared socket buffers independent nominated-seat plans');
 check(c.state.plans.every(p=>typeof p.stake==='string'&&p.stake.length>0),'Every pending approach states stakes before resolution');
 assert.deepEqual(readyIdentity(c.state),baseline,'Pending approaches do not spend hero resources');
 if(count>1){check(c.state.conflict===true,'Quiet and aggressive intentions produce explicit conflict');const wrong=await c.command('STAKE_CONFIRM',{seat_index:1,proposal_id:planFor(c,listener,'listen').id,accept:true});check(wrong.type==='ERROR','One nominated seat cannot approve another seat plan');}
 const listening=planFor(c,listener,'listen');
 if(count===1){await confirm(c,1,listening,false);check(!planFor(c,1),'Declined solo plan clears safely');assert.deepEqual(readyIdentity(c.state),baseline);await c.ok('TABLE_PROPOSE',{seat_index:1,text:'Я прислушиваюсь к голосам за дверью'});}
 const packet=await confirm(c,listener,planFor(c,listener,'listen'));
 check(!planFor(c,listener),'Confirmed individual plan resolves and disappears');
 if(count>1)check(!!planFor(c,1,'force'),'Resolving later out-of-floor plan preserves earlier other-seat intention');
 const version=c.state.state_version;
 check((await c.send(packet)).result==='duplicate'&&c.state.state_version===version,'Confirmation retry never resolves a shared plan twice');
 check(c.state.seats[listener-1].secret_count>=1,'Private result is represented by a closed-curtain count');
 for(const p of [...c.state.plans])await confirm(c,p.seat,p,false);
 check(c.state.plans.length===0&&!c.state.conflict,'Declining remaining plans clears conflict without executing them');
 curtainSafe(c);
 const revealVersion=c.state.state_version;
 const shown=await c.ok('PRIVATE_REVEAL',{seat_index:listener});
 check(shown.type==='PRIVATE_INFO'&&shown.seat_index===listener&&Array.isArray(shown.observations)&&shown.observations.length>=1,'Only explicit named-seat reveal returns dedicated private payload');
 check(c.state.state_version===revealVersion,'Opening privacy curtain does not advance gameplay');
 const facts=shown.observations.map(full=>({full,detail:full.split(/ \/ \d+\. /u).at(-1)}));
 for(const fact of facts)privateValues.push(fact.full,fact.detail);
 current.privateObservationCount=facts.length;curtainSafe(c,facts);
 c.disconnect();await c.resume();curtainSafe(c,facts);
 const shownAgain=await c.ok('PRIVATE_REVEAL',{seat_index:listener});assert.deepEqual(shownAgain.observations,shown.observations,'Explicit reveal after reconnect reads persisted original facts');
 if(count>1){const other=await c.ok('PRIVATE_REVEAL',{seat_index:1});check(other.type==='PRIVATE_INFO'&&other.seat_index===1&&other.observations.length===0,'Another seat curtain does not contain listener facts');}
 await battle(c,count,facts,listener);
 curtainSafe(c,facts);
 check(c.frames.filter(m=>m.type==='DRAFT_UPDATED').length===1,'Shared session used one initial create and no guest joins');
 check(current.steps.every(s=>s.command!=='SEAT_JOIN'),'No manual seat joins used in shared device mode');
 current.frames=c.frames.length;current.finalVersion=c.state.state_version;current.status='pass';
 c.disconnect();client=null;
}

async function battle(c,count,facts,listener){
 const floor=c.state.seats.find(s=>s.player_id===c.state.turn_floor)?.seat_index??c.state.spotlight??1;
 const before=readyIdentity(c.state);
 await c.ok('TABLE_ACTION',{seat_index:floor,action:'encounter'});
 check(c.state.phase==='explore'&&!!planFor(c,floor,'encounter'),'Encounter card waits for explicit stakes confirmation');
 assert.deepEqual(readyIdentity(c.state),before,'Unconfirmed encounter spends no resources');
 await confirm(c,floor,planFor(c,floor,'encounter'));
 check(c.state.phase==='combat'&&c.state.combat.initiative.length>=count+2,'Confirmed encounter rolls real party and enemy initiative');
 for(const p of c.state.combat.participants.filter(p=>p.side==='enemy'))check(!Object.hasOwn(p,'hp')&&!Object.hasOwn(p,'maxHp')&&!Object.hasOwn(p,'ac'),'Common combat projection hides enemy statistics');
 let restarted=false,acted=false,reacted=false,declinedAll=false;
 for(let step=0;step<60;step++){
  const reactions=c.state.reactions??[];
  if(reactions.length){
   const windowId=reactions[0].window_id;
   check(c.state.combat.phase==='reaction_window'&&c.state.turn_floor===null,'Real reaction interrupts shared combat turn');
   if(!restarted){
    check(c.state.reactions.every(r=>r.expires_at_ms===null),'Shared untimed reaction has no clock deadline');
    const pending=JSON.stringify(publicRoom(c.state));await sleep(250);
    check(JSON.stringify(publicRoom(c.state))===pending,'Shared untimed combat waits for the explicit player decision');
    const snapshot=publicRoom(c.state);c.disconnect();await stop();await start();await c.resume();
    assert.deepEqual(publicRoom(c.state),snapshot,'Restart restores exact common initiative, window, plans and resources');
    const restoredPrivate=await c.ok('PRIVATE_REVEAL',{seat_index:listener});
    check(restoredPrivate.type==='PRIVATE_INFO'&&JSON.stringify(restoredPrivate.observations)===JSON.stringify(facts.map(f=>f.full)),'Explicit curtain reveal after server restart reads identical persisted private facts');
    curtainSafe(c,facts);check(true,'Actual shared-device combat reaction survives process restart');restarted=true;
   }
   const next=c.state.reactions[0];
   if(count===4&&!declinedAll){
    await c.ok('DECLINE_ALL',{seat_index:1,window_id:next.window_id});check(!(c.state.reactions??[]).some(r=>r.window_id===windowId),'Common decline-all closes remaining reactions for exact window');declinedAll=true;
   }else{
    const choice=reacted?next.options.find(o=>o.id==='decline'):next.options.find(o=>o.id!=='decline');
    check(!!choice,'Prompted shared seat has a genuine legal reaction');
    const priorVersion=c.state.state_version;
    const stale=await c.command('REACTION_DECISION',{seat_index:next.seat,window_id:next.window_id,decision:'decline'},{state_version:Math.max(0,priorVersion-1)});
    check(stale.result==='stale'||stale.code==='stale','Stale shared reaction is rejected');
    check(c.state.state_version===priorVersion,'Rejected shared reaction preserves state version');
    const response=c.packet('REACTION_DECISION',{seat_index:next.seat,window_id:next.window_id,decision:choice.id==='decline'?'decline':'use',...(choice.id==='decline'?{}:{action_id:choice.id})});
    const reply=await c.send(response);check(reply.type==='ROOM_SYNC'&&reply.result==='ok','Correct prompted seat executes real '+choice.id);
    const after=publicRoom(c.state),version=c.state.state_version;
    check((await c.send(response)).result==='duplicate'&&c.state.state_version===version,'Shared reaction retry is idempotent');
    assert.deepEqual(publicRoom(c.state),after,'Duplicate reaction does not change public resources');
    if(choice.id!=='decline'){current.reactionUsed=choice.id;reacted=true;}
   }
  }else{
   const seat=c.state.seats.find(s=>s.player_id===c.state.combat.active)?.seat_index;
   check(!!seat&&c.state.turn_floor===c.state.combat.active,'Shared turn floor follows actual initiative owner');
   if(count>1){const wrong=seat===1?2:1;check((await c.command('TABLE_ACTION',{seat_index:wrong,action:'end-turn'})).type==='ERROR','Inactive shared seat cannot take another hero combat turn');}
   if(!acted){
    // Only choose an action the seat can actually perform. The guard can
    // occupy +5 ft and a caster holding a focus may lack a weapon attack.
    const action=c.state.actions.find(a=>a.id==='move:5')??c.state.actions.find(a=>a.id==='move:-5')
     ??c.state.actions.find(a=>/^(attack:|throw:|cast:fire-bolt:)/.test(a.id));
    check(!!action,'Active shared seat has a genuine movement or attack action');
    const combat=JSON.stringify(c.state.combat);
    await c.ok('TABLE_ACTION',{seat_index:seat,action:action.id,intent_mode:'draft'});
    const plan=planFor(c,seat,action.id);check(!!plan,'Combat card action creates explicit confirmation plan');
    check(JSON.stringify(c.state.combat)===combat,'Combat proposal preserves all pending resources and positions');
    await confirm(c,seat,plan,false);check(JSON.stringify(c.state.combat)===combat,'Cancelled combat action spends nothing');
    await c.ok('TABLE_ACTION',{seat_index:seat,action:action.id,intent_mode:'draft'});const confirmPacket=await confirm(c,seat,planFor(c,seat,action.id));
    const after=publicRoom(c.state),version=c.state.state_version;
    check((await c.send(confirmPacket)).result==='duplicate'&&c.state.state_version===version,'Confirmed combat action executes once on retry');
    assert.deepEqual(publicRoom(c.state),after);acted=true;
   }else await seatAction(c,seat,'end-turn');
  }
  if(restarted&&acted&&reacted&&(count!==4||declinedAll))break;
  check(c.state.phase==='combat','Real shared encounter remains live until required gates execute');
 }
 check(restarted&&acted&&reacted&&(count!==4||declinedAll),'Shared combat confirmation, actual reaction and restart gates completed');
 const beforeReconnect=publicRoom(c.state);c.disconnect();await c.resume();assert.deepEqual(publicRoom(c.state),beforeReconnect,'Single-device reconnect keeps current shared combat');
 curtainSafe(c,facts);
}

try{
 await start();for(const count of [1,2,3,4])await scenario(count);
 report.status='pass';
}catch(error){report.status='failed';report.failure={name:error.name,message:error.message};if(current)current.status='failed';process.exitCode=1;
}finally{
 client?.disconnect();try{await stop();}catch(error){report.shutdownError=error.message;report.status='failed';process.exitCode=1;}
 report.finishedAt=new Date().toISOString();
 report.sourceHashesAfter=await hashes();report.sourcesStable=JSON.stringify(report.sourceHashesAfter)===JSON.stringify(report.sourceHashes);
 if(report.status==='pass'&&!report.sourcesStable){report.status='failed';report.failure={name:'SourceChanged',message:'Server and shared proof sources changed during run'};process.exitCode=1;}
 if(report.failure)for(const value of [...tokens,...privateValues])if(value)report.failure.message=report.failure.message.replaceAll(value,'[private-qa-redacted]');
 await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
 let safeLogs=logs;for(const value of [...tokens,...privateValues])if(value)safeLogs=safeLogs.replaceAll(value,'[private-qa-redacted]');
 await writeFile(resolve(out,'server.log'),safeLogs,{mode:0o600});
 console.log(JSON.stringify({status:report.status,counts:report.cases.map(c=>({count:c.count,status:c.status,assertions:c.assertions.length})),evidence:resolve(out,'report.json'),failure:report.failure??null}));
}
