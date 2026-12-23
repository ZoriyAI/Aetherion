import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import Database from 'better-sqlite3'
import type {Config} from '../src/contract.ts'
import {makeScene,createActor,sceneActions,resolveExploration,finishCombatStep,type Scene} from '../src/table-scene.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import {beginPartyCombat,partyCombatStep,partyCombatView} from '../src/party-combat.ts'
import {openStore} from '../src/store.ts'
import {partyFixtureJson} from './fixtures/tactical-state.ts'

const heroes=[
 {heroName:'North QA',playerRealName:'North player QA',classId:'wizard' as const,speciesId:'elf',backgroundId:'sage'},
 {heroName:'South QA',playerRealName:'South player QA',classId:'cleric' as const,speciesId:'human',backgroundId:'acolyte'}
]
const config:Config={heroName:'',archetype:'SPECIALIST',locale:'en-US',worldPrompt:'A missing witness and a rain-soaked library.',setting:'noir',tone:'mystery',scope:'campaign',lines:'',veils:'',strictDnd2024:true}
function scene(strict=true){
 const c:Config={...config,strictDnd2024:strict,worldId:randomUUID()};c.worldRoster=buildWorldRoster(c,c.worldId!)
 const s=makeScene(c,5,true);s.actors.a=createActor(s,heroes[0]);s.actors.b=createActor(s,heroes[1]);s.phase='explore';s.floor='a'
 return s
}
function forceCheckOutcome(s:Scene,success:boolean){for(const actor of Object.values(s.actors)){
 for(const ability of Object.keys(actor.hero.stats))actor.hero.stats[ability]=success?30:1
 actor.hero.exhaustion=success?0:5
 actor.hero.skillProficiencies=success?['perception','investigation','persuasion','athletics','stealth']:[]
 actor.hero.expertiseSkills=success?[...actor.hero.skillProficiencies]:[]
 actor.hero.jackOfAllTrades=false
}}
function act(s:Scene,action:string){resolveExploration(s,Object.keys(s.actors),s.floor,action)}

test('strict unrelated failures keep exploration, information privacy, real consequences and all exits',()=>{
 const s=scene();forceCheckOutcome(s,false)
 const clock=s.campaign!.front.clock
 for(const action of ['listen','inspect','listen','inspect']){
  const actor=s.floor;act(s,action)
  assert.equal(s.phase,'explore');assert.notEqual(s.floor,actor);assert.equal(s.combat,undefined)
  assert.match(s.observations![actor].at(-1)!,/Nothing conclusive/)
  assert.doesNotMatch(s.gm,/Nothing conclusive|Alarm|\/3/)
 }
 assert.equal(s.alarm,0);assert.equal(s.campaign!.front.clock,clock)
 for(const action of ['negotiate','force','sneak','negotiate'])act(s,action)
 assert.equal(s.phase,'explore');assert.equal(s.alarm,4);assert.equal(s.campaign!.front.clock,clock+4)
 assert.match(s.gm,/opposition is suspicious/);assert.doesNotMatch(s.gm,/\/3/)
 assert.ok(sceneActions(s,s.floor).some(a=>a.id==='encounter'));assert.ok(sceneActions(s,s.floor).some(a=>a.id.startsWith('travel:')))
 for(const option of sceneActions(s,s.floor))assert.doesNotMatch(option.detail??'',/\/3/)
 // A successful attempt with a pre-existing high alarm must not trigger combat either.
 forceCheckOutcome(s,true);const solver=s.floor;act(s,'inspect');s.floor=solver
 assert.equal(s.phase,'explore');assert.ok(sceneActions(s,solver).some(a=>a.id==='open'))
 act(s,'open');assert.ok(s.campaign!.completed.includes(s.campaign!.current));assert.equal(s.phase,'explore')
 const route=sceneActions(s,s.floor).find(a=>a.id.startsWith('travel:'))!;act(s,route.id)
 assert.equal(s.phase,'explore');assert.equal(s.combat,undefined)
 act(s,'encounter');assert.equal(s.phase,'combat');assert.ok(s.combat)
})

test('authored non-strict failure threshold still starts combat',()=>{
 const s=scene(false);forceCheckOutcome(s,false)
 for(const action of ['listen','inspect']){act(s,action);assert.equal(s.phase,'explore')}
 assert.equal(s.alarm,2);assert.equal(s.campaign!.front.clock,2)
 act(s,'sneak');assert.equal(s.alarm,3);assert.equal(s.phase,'combat');assert.ok(s.combat)
})

test('new scenes are untimed; explicit timers and legacy saved settings retain their policy',()=>{
 const s=scene();assert.equal(s.reactionSeconds,0)
 s.combat=beginPartyCombat(s.actors,min=>min);s.phase='combat'
 for(let i=0;i<40&&!s.combat.window;i++){
  const id=partyCombatView(s.combat,s.actors,'a').active!;partyCombatStep(s.combat,s.actors,id,'end-turn',min=>min)
 }
 assert.ok(s.combat.window);finishCombatStep(s);assert.equal(s.deadline,undefined)
 s.reactionSeconds=15;finishCombatStep(s);const deadline=structuredClone(s.deadline as Scene['deadline']);assert.ok(deadline!.at>Date.now())
 finishCombatStep(s);assert.deepEqual(s.deadline,deadline)
 s.reactionSeconds=0;finishCombatStep(s);assert.equal(s.deadline,undefined)
 // Existing saves predating the setting keep their original 120-second behavior.
 delete s.reactionSeconds;finishCombatStep(s);assert.ok((s.deadline as Scene['deadline'])!.at-Date.now()>119000)
})

for(const mode of ['multi_device','shared_device'] as const)for(const seconds of [undefined,0,15,120])test(`${mode} ${seconds??'default'} timer policy persists and pending reactions resume by explicit response`,async()=>{
 const dir=resolve('.local/alpha4/table-pace',randomUUID());mkdirSync(dir,{recursive:true,mode:0o700});const file=resolve(dir,'table.sqlite')
 const campaign=randomUUID(),players:string[]=[randomUUID(),randomUUID()],tokens:string[]=[]
 let store=openStore(file),version=0
 type Packet=Parameters<typeof store.table.handle>[0]
 const view=(seat=1)=>store.table.project(campaign,players[mode==='shared_device'?0:seat-1])
 const packet=(type:string,seat=1,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat-1],turn_id:randomUUID(),state_version:version,seat_token:tokens[mode==='shared_device'?0:seat-1],...(mode==='shared_device'&&type!=='SEAT_RESUME'?{seat_index:seat as 1|2}:{}),...extra})
 const send=async(type:string,seat=1,extra:Partial<Packet>={})=>{const result=await store.table.handle(packet(type,seat,extra));version=view().state_version;return result}
 const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene}finally{db.close()}}
 try{
  const created=await store.table.create(packet('SESSION_CREATE',1,{player_count:2,table_mode:mode,offline:true,config:{...config,startLevel:5},...(seconds===undefined?{}:{reaction_seconds:seconds})}));tokens[0]=created.seat_token
  if(mode==='multi_device')tokens[1]=(await store.table.handle(packet('SEAT_JOIN',2,{invite_code:created.invite_code}))).seat_token!
  await send('SEAT_READY',1,{hero:heroes[0]});await send('SEAT_READY',2,{hero:heroes[1]});await send('TABLE_START')
  assert.equal(view().reaction_seconds,seconds??0)
  // Fixture uses the actual reducer to reach a reaction, with retained isolated SQLite only.
  const s=read();s.combat=beginPartyCombat(s.actors,min=>min);s.phase='combat';s.campaign!.battles=1
  for(let i=0;i<40&&!s.combat.window;i++){
   const id=partyCombatView(s.combat,s.actors,players[0]).active!;partyCombatStep(s.combat,s.actors,id,'end-turn',min=>min)
  }
  assert.ok(s.combat.window);finishCombatStep(s)
  const db=new Database(file);try{db.prepare('UPDATE campaigns SET state=? WHERE id=?').run(partyFixtureJson(campaign,s),campaign)}finally{db.close()}
  const windowId=s.combat.window!.id,prior=read(),deadline=store.table.deadline(campaign)
  if((seconds??0)===0){
   assert.equal(deadline,undefined)
   assert.equal(store.table.expire(campaign,windowId,Date.now()+365*24*60*60*1000),false)
   assert.deepEqual(read(),prior)
  }else assert.equal(deadline!.id,windowId)
  store.close();store=openStore(file);assert.equal(view().reaction_seconds,seconds??0);assert.deepEqual(read(),prior)
  for(let seat=1;seat<=2;seat++){
   await send('SEAT_RESUME',seat)
   const member=view(seat)
   if((seconds??0)===0){assert.equal(member.window?.expires_at_ms,undefined);if(mode==='shared_device')assert.ok(member.reactions!.every(r=>r.expires_at_ms===null))}
  }
  assert.deepEqual(read(),prior)
  let response:Packet|undefined
  for(let step=0;step<8&&read().combat?.window?.id===windowId;step++){
   const live=read(),eligible=live.combat!.window!.eligible.find(id=>players.includes(id)&&partyCombatView(live.combat!,live.actors,id).actions.some(a=>a.id==='decline'))!
   assert.ok(eligible)
   response=packet('REACTION_DECISION',players.indexOf(eligible)+1,{window_id:windowId,decision:'decline'})
   assert.equal((await store.table.handle(response)).result,'ok');version=view().state_version
  }
  assert.notEqual(read().combat?.window?.id,windowId,'explicit answers resume suspended combat')
  const after=read();assert.equal((await store.table.handle(response!)).result,'duplicate');assert.deepEqual(read(),after)
 }finally{store.close()}
})
