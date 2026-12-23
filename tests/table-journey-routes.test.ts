import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import Database from 'better-sqlite3'
import {openStore} from '../src/store.ts'
import type {Config} from '../src/contract.ts'
import {makeScene,createActor,resolveExploration,sceneActions,type Scene} from '../src/table-scene.ts'
import {tableWorldTravel,tableWorldActions} from '../src/table-world.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import {localLight} from '../src/campaign-environment.ts'
const config:Config={locale:'en-US',setting:'fantasy',strictDnd2024:true,heroName:'',archetype:'STRIKER',tone:'heroic',worldPrompt:'A frontier town explored on foot',lines:'',veils:''}
const hero=(name:string)=>({heroName:name,playerRealName:'QA '+name,classId:'fighter' as const,speciesId:'human',backgroundId:'soldier'})
const noRoll=()=>{throw new Error('This transition requires no dice')}
function fixture(){
 const c={...config,worldId:randomUUID()};c.worldRoster=buildWorldRoster(c,c.worldId)
 const s=makeScene(c,1,true);s.actors={one:createActor(s,hero('North')),two:createActor(s,hero('South'))};s.floor='one';s.phase='explore';return s
}
const target=(s:Scene)=>s.campaign!.graph.nodes.find(n=>n.id===s.campaign!.current)!.links[0]

test('ordinary new worlds author every outgoing and return foot route once, with visible provenance and legal pace costs',()=>{
 const s=fixture(),from=s.campaign!.current,to=target(s),before=s.actors.one.minutes,routes=structuredClone(s.campaign!.routes)
 for(const node of s.campaign!.graph.nodes)for(const link of node.links){const route=routes![node.id+':'+link];assert.equal(route.normalMinutes,30);assert.equal(route.mode,'foot');assert.equal(route.provenance.policy,'local-foot-links-v1')}
 assert.match(tableWorldActions(s).find(a=>a.id==='travel:'+to)!.detail!,/30 minutes on foot.*local world planner/)
 resolveExploration(s,['one','two'],'one','journey:pace:Fast',noRoll)
 resolveExploration(s,['one','two'],'one','travel:'+to,noRoll)
 assert.equal(s.actors.one.minutes,before+22.5);assert.equal(s.actors.two.minutes,before+22.5)
 resolveExploration(s,['one','two'],'one','journey:pace:Slow',noRoll)
 resolveExploration(s,['one','two'],'one','travel:'+from,noRoll)
 assert.equal(s.actors.one.minutes,before+67.5);assert.equal(s.actors.two.node,from);assert.deepEqual(s.campaign!.routes,routes)
 assert.equal(s.actors.one.journey!.lastTravel!.distanceMiles,null)
 assert.equal(s.actors.one.journey!.supplies,undefined);assert.equal(s.actors.one.journey!.carry,undefined)
})

test('party cannot omit an overloaded or immobile member or evade a known distance by switching speaker',()=>{
 const s=fixture(),to=target(s),key=s.campaign!.current+':'+to
 s.actors.two.journey={pace:'Normal',accountedMinute:s.actors.two.minutes,carry:{gearWeightLb:10000,totalCoins:0},routes:{[key]:{miles:6,difficultTerrain:true}}}
 let before=JSON.stringify(s);assert.throws(()=>tableWorldTravel(s,['one'],to,noRoll),/unavailable/);assert.equal(JSON.stringify(s),before)
 assert.throws(()=>tableWorldTravel(s,['one','two'],to,noRoll),/capacity/);assert.equal(JSON.stringify(s),before)
 s.actors.two.journey.carry=undefined;s.actors.two.hero.conditions=['Restrained'];before=JSON.stringify(s)
 assert.throws(()=>tableWorldTravel(s,['one','two'],to,noRoll),/cannot travel/);assert.equal(JSON.stringify(s),before)
 s.actors.two.hero.conditions=[];const minute=s.actors.one.minutes;tableWorldTravel(s,['one','two'],to,noRoll)
 assert.equal(s.actors.one.minutes,minute+240);assert.equal(s.campaign!.lastTravel!.provenance,'explicit-distance')
})

test('actual held equipment can prove overload even when complete carry manifest is missing',()=>{
 const s=fixture();s.actors.two.society!.market={held:{torch:10000},stock:{}}
 const before=JSON.stringify(s);assert.throws(()=>tableWorldTravel(s,['one','two'],target(s),noRoll),/capacity/);assert.equal(JSON.stringify(s),before)
})

test('travel advances real condition, concentration and light expiry without buying or burning items',()=>{
 const s=fixture(),from=s.campaign!.current,to=target(s),g=s.actors.one,start=g.minutes
 g.environment={lights:{[from]:{kind:'torch',expiresAt:start+20,brightFt:20,dimFt:20}}}
 g.conditionDurations=[{condition:'Poisoned',expiresAtMinute:start+20}];g.hero.conditions=['Poisoned'];g.role.concentration='shield-of-faith';g.role.concentrationRounds=100
 const inventory=structuredClone(g.inventory),gold=g.hero.gold
 tableWorldTravel(s,['one','two'],to,noRoll)
 assert.deepEqual(s.actors.one.hero.conditions,[]);assert.equal(s.actors.one.role.concentration,null)
 tableWorldTravel(s,['one','two'],from,noRoll)
 assert.equal(localLight(s.actors.one).source,undefined);assert.deepEqual(s.actors.one.inventory,inventory);assert.equal(s.actors.one.hero.gold,gold)
})

test('legacy and unsupported transport retain unknown costs explicitly and never receive invented route data',()=>{
 for(const s of [fixture(),makeScene({...config,worldPrompt:'Travel between orbital space stations'},1,true)]){
  if(!Object.keys(s.actors).length){s.actors=fixture().actors;s.floor='one';s.phase='explore'}else s.campaign!.routes=undefined
  const before=s.actors.one.minutes;assert.match(tableWorldActions(s)[0].detail!,/unknown.*unaccounted/)
  const line=tableWorldTravel(s,['one','two'],target(s),noRoll)
  assert.match(line,/unknown.*unaccounted/);assert.equal(s.campaign!.lastTravel!.minutes,null);assert.equal(s.actors.one.minutes,before)
  assert.ok(!s.campaign!.routes||!Object.keys(s.campaign!.routes).length)
 }
})

test('a bad route or failed provision settlement leaves the entire party, world and clocks unchanged',()=>{
 const s=fixture(),to=target(s),key=s.campaign!.current+':'+to
 s.campaign!.routeMinutes={[key]:-1};let before=JSON.stringify(s)
 assert.throws(()=>tableWorldTravel(s,['one','two'],to,noRoll),/Invalid/);assert.equal(JSON.stringify(s),before)
 s.campaign!.routeMinutes[key]=1440;s.actors.two.journey={pace:'Normal',accountedMinute:s.actors.two.minutes,supplies:{foodLb:0,waterGallons:1,size:'Medium',daysWithoutFood:0}}
 before=JSON.stringify(s);assert.throws(()=>tableWorldTravel(s,['one','two'],to,noRoll),/requires no dice/);assert.equal(JSON.stringify(s),before)
})

for(const mode of ['shared_device','multi_device'] as const)for(const locale of ['ru-RU','en-US'] as const)test(`retained real table ${mode} ${locale}: creation, pace, forward travel, reopen, resume, dedupe and return`,async()=>{
 const dir=resolve('.local/table-journey-routes',randomUUID());mkdirSync(dir,{recursive:true});const file=resolve(dir,'table.sqlite')
 let store=openStore(file),version=0;const campaign=randomUUID(),players:string[]=[randomUUID(),randomUUID()],tokens:string[]=[]
 type Packet=Parameters<typeof store.table.handle>[0]
 const packet=(type:string,seat=0,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat],seat_token:mode==='shared_device'?tokens[0]:tokens[seat],turn_id:randomUUID(),state_version:version,...(mode==='shared_device'&&type!=='SEAT_RESUME'?{seat_index:seat+1 as 1|2}:{}),...extra})
 const created=await store.table.create(packet('SESSION_CREATE',0,{offline:true,player_count:2,table_mode:mode,config:{...config,locale}}));tokens[0]=created.seat_token
 const send=async(type:string,seat=0,extra:Partial<Packet>={})=>{const r=await store.table.handle(packet(type,seat,extra));version=store.table.project(campaign,players[0]).state_version;return r}
 if(mode==='multi_device')tokens[1]=(await send('SEAT_JOIN',1,{invite_code:created.invite_code,locale})).seat_token!
 else players[1]=store.table.project(campaign,players[0]).seats[1].player_id
 const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene}finally{db.close()}}
 const act=async(action:string)=>{
  const actionPacket=packet('TABLE_ACTION',0,{action});await store.table.handle(actionPacket);version=store.table.project(campaign,players[0]).state_version
  const s=read(),plan=s.shared?.plans[0]
  if(plan){const commit=packet('STAKE_CONFIRM',0,{proposal_id:plan.id,accept:true});await store.table.handle(commit);version=store.table.project(campaign,players[0]).state_version;return commit}
  return actionPacket
 }
 try{
  for(let seat=0;seat<2;seat++)await send('SEAT_READY',seat,{hero:hero(seat?'South':'North')})
  await send('TABLE_START');const initial=read(),from=initial.campaign!.current,to=target(initial),before=initial.actors[players[0]].minutes
  await act('journey:pace:Fast');const commit=await act('travel:'+to),traveled=read()
  for(const g of Object.values(traveled.actors)){assert.equal(g.minutes,before+22.5);assert.equal(g.node,to);assert.equal(g.journey!.supplies,undefined);assert.equal(g.journey!.carry,undefined)}
  assert.deepEqual(traveled.campaign!.lastTravel!.provenance,{kind:'server-authored',policy:'local-foot-links-v1'})
  assert.match(traveled.gm,/22\.5/);store.close();store=openStore(file)
  await send('SEAT_RESUME',0);assert.deepEqual(read(),traveled)
  assert.equal((await store.table.handle(commit)).result,'duplicate');assert.deepEqual(read(),traveled)
  await act('travel:'+from);const returned=read()
  assert.equal(returned.campaign!.current,from);for(const g of Object.values(returned.actors))assert.equal(g.minutes,before+45)
  assert.deepEqual(returned.campaign!.routes,initial.campaign!.routes)
  assert.ok(sceneActions(returned,returned.floor).some(a=>a.id.startsWith('travel:')))
  writeFileSync(resolve(dir,'report.json'),JSON.stringify({status:'pass',mode,locale,workflow:'SESSION_CREATE, SEAT_READY, TABLE_START, Fast pace, forward, reopen, SEAT_RESUME, shared confirm duplicate, return',before,after:before+45,routeProvenance:returned.campaign!.lastTravel!.provenance,boundary:'Actual store and retained SQLite. Browser, speech, physical device and owner acceptance not exercised.'},null,2))
 }finally{store.close()}
})
