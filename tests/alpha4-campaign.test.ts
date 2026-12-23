import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import Database from 'better-sqlite3'
import type {Config} from '../src/contract.ts'
import {makeScene,createActor,sceneActions,resolveExploration,finishCombatStep,type Scene} from '../src/table-scene.ts'
import {projectTableWorld,tableWorldOpening,makeTableWorld} from '../src/table-world.ts'
import {localTableWorld} from '../src/table-world-content.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import {beginPartyCombat} from '../src/party-combat.ts'
import {proposeTableAction} from '../src/table-intent.ts'
import {proposeInfluence} from '../src/table-influence.ts'
import {openStore} from '../src/store.ts'
import {privateInfo,prepareDevice} from '../src/shared-device.ts'

const heroes=[
 {heroName:'Iris',playerRealName:'One QA',classId:'wizard' as const,speciesId:'elf',backgroundId:'sage'},
 {heroName:'Stone',playerRealName:'Two QA',classId:'fighter' as const,speciesId:'dwarf',backgroundId:'soldier'},
 {heroName:'Light',playerRealName:'Three QA',classId:'cleric' as const,speciesId:'human',backgroundId:'acolyte'},
 {heroName:'Shade',playerRealName:'Four QA',classId:'rogue' as const,speciesId:'gnome',backgroundId:'criminal'}
]
function config(setting='noir',locale:Config['locale']='en-US',worldPrompt='A rain-soaked city, a vanished witness, and forged company records.'):Config{
 const c:Config={heroName:'',archetype:'SPECIALIST',setting,locale,worldPrompt,tone:'mystery',scope:'campaign',lines:'',veils:'',strictDnd2024:true,worldId:randomUUID()}
 c.worldRoster=buildWorldRoster(c,c.worldId!);c.seed=localTableWorld(c);return c
}
function scene(c=config()){
 const s=makeScene(c,5,true)
 s.actors.a=createActor(s,heroes[0]);s.actors.b=createActor(s,heroes[1]);s.phase='explore';s.floor='a';s.gm=tableWorldOpening(s)
 return s
}
function act(s:Scene,action:string){resolveExploration(s,Object.keys(s.actors),s.floor,action)}
function go(s:Scene,target:string){
 const graph=s.campaign!.graph,start=s.campaign!.current,queue=[[start]],seen=new Set([start]);let path:string[]|undefined
 while(queue.length){const next=queue.shift()!;if(next.at(-1)===target){path=next;break}for(const id of graph.nodes.find(n=>n.id===next.at(-1))!.links)if(!seen.has(id)){seen.add(id);queue.push([...next,id])}}
 assert.ok(path);for(const id of path.slice(1))act(s,'travel:'+id)
}
function resolveLocation(s:Scene,approach='inspect'){
 // Isolated deterministic domain fixture: checks still execute real server crypto RNG;
 // elevated fixture ability removes chance from campaign branching assertions.
 boostFixture(s)
 const actor=s.floor
 if(approach==='negotiate'){
  const npc=s.actors[actor].npcs.find(n=>n.node===s.campaign!.current)!
  assert.ok(npc,'social campaign branch has an actual current NPC')
  const proposal=proposeInfluence(s,actor,`I persuade ${npc.name.en} to help the party`)
  assert.ok(proposal&&'action'in proposal);assert.match(proposal.stake,/DC 15/)
  act(s,proposal.action);assert.equal(s.influence!.last!.success,true);assert.equal(s.influence!.last!.request,'aid')
 }else act(s,approach)
 if(s.floor!==actor)s.floor=actor
 assert.ok(sceneActions(s,actor).some(a=>a.id==='open'));act(s,'open')
}
function boostFixture(s:Scene){for(const actor of Object.values(s.actors)){
 for(const ability of Object.keys(actor.hero.stats))actor.hero.stats[ability]=30
 actor.hero.skillProficiencies=['perception','investigation','persuasion','athletics','stealth']
 actor.hero.expertiseSkills=[...actor.hero.skillProficiencies]
}}

test('different declared genres create appropriate connected playable graphs rather than a universal gate',()=>{
 for(const [setting,prompt,expected] of [
  ['noir','A detective seeks a vanished witness in a rainy city.','Newspaper Archive'],
  ['cyberpunk','Neon districts resist a corporate network takeover.','Data Vault'],
  ['fantasy','An orbital spaceship has lost contact with its command core.','Mission Archive'],
  ['western','A frontier town disputes stolen water rights.','Land Records'],
  ['horror','A deserted horror town loses its witnesses.','Missing Persons Archive']
 ]){
  const s=scene(config(setting,'en-US',prompt)),view=projectTableWorld(s)!
  assert.ok(view.locations.length>=5);assert.ok(view.locations.some(n=>n.title===expected));assert.ok(view.routes.length>=3)
  assert.doesNotMatch(s.gm,/floodgate|rising water|sentry grips/i)
  const reached=new Set([s.campaign!.graph.start]);for(const id of reached)for(const next of s.campaign!.graph.nodes.find(n=>n.id===id)!.links)reached.add(next)
  assert.equal(reached.size,view.locations.length);assert.ok(sceneActions(s,s.floor).some(a=>a.id==='inspect'))
 }
})

test('branch choices, evidence, allies, consequential endings and private discoveries survive real reducer roundtrips',()=>{
 const s=scene();prepareDevice(s,2)
 resolveLocation(s)
 assert.equal(s.phase,'explore');assert.equal(s.campaign!.evidence.length,1)
 go(s,'market');resolveLocation(s,'negotiate')
 assert.equal(s.campaign!.allies.length,1)
 const restored:Scene=JSON.parse(JSON.stringify(s));assert.deepEqual(projectTableWorld(restored),projectTableWorld(s))
 go(restored,'spire');assert.ok(sceneActions(restored,restored.floor).some(a=>a.id==='resolve:protect'))
 assert.ok(!sceneActions(restored,restored.floor).some(a=>a.id==='resolve:expose'))
 act(restored,'resolve:protect');assert.equal(restored.phase,'won');assert.match(restored.gm,/confidential/)
 const expected=JSON.parse(JSON.stringify(s.actors)) as Scene['actors']
 for(const member of Object.values(expected)){
  member.node='spire';member.minutes+=30
  const journey=(member as typeof member & {journey:import('../src/campaign-journey.ts').CampaignJourneyState}).journey
  journey.accountedMinute+=30
  journey.lastTravel={from:'market',to:'spire',minutes:30,pace:'Normal',distanceMiles:null}
 }
 assert.deepEqual(restored.actors,expected,'travel updates the clock, route and position while preserving all other hero state')
 const alternate=scene();resolveLocation(alternate);go(alternate,'archive');resolveLocation(alternate);go(alternate,'spire');act(alternate,'resolve:expose')
 assert.equal(alternate.phase,'won');assert.match(alternate.gm,/no longer remain hidden/);assert.notEqual(alternate.gm,restored.gm)
})

test('private discovery never enters public campaign projection and stale location routes cannot resolve another node',()=>{
 const s=scene();prepareDevice(s,2)
 boostFixture(s);act(s,'inspect')
 const secret=s.observations!.a[0],detail=s.privateRoutes!.a
 assert.ok(detail);assert.ok(!JSON.stringify(projectTableWorld(s)).includes(detail));assert.ok(!s.log.some(line=>line.includes(detail)))
 assert.deepEqual(privateInfo(s,'b',2).observations,[])
 assert.deepEqual(privateInfo(JSON.parse(JSON.stringify(s)),'a',1).observations,[secret])
 const route=projectTableWorld(s)!.routes[0];act(s,route.id)
 assert.ok(!sceneActions(s,s.floor).some(a=>a.id==='open'));assert.deepEqual(s.privateRoutes,{})
 assert.deepEqual(s.observations!.a,[secret]);assert.equal(s.campaign!.front.clock,1)
 assert.throws(()=>act(s,'travel:missing'),/unavailable/)
})

test('gate is authored only when explicitly requested and old saves retain their original terminal behavior',()=>{
 const c=config('noir','ru-RU','Люди за закрытым шлюзом старой плотины.'),s=scene(c)
 assert.equal(s.campaign!.gateOpening,true);assert.match(s.gm,/Вода поднимается/);resolveLocation(s)
 assert.equal(s.phase,'explore');assert.match(s.gm,/Люди спасены/);assert.ok(projectTableWorld(s)!.routes.length>=3)
 const noGate=makeTableWorld(config('fantasy','en-US','An orbital station airlock and an abandoned archive.'));assert.equal(noGate.gateOpening,false)
 const legacy=scene(c);legacy.campaign=undefined;legacy.solution='A visible route';act(legacy,'open');assert.equal(legacy.phase,'won');assert.match(legacy.gm,/Шлюз открыт/)
})

test('combat victory resolves only the current scene and preserves the continuing campaign and party resources',()=>{
 const s=scene(),hp=Object.fromEntries(Object.entries(s.actors).map(([id,a])=>[id,a.hero.hp]))
 s.combat=beginPartyCombat(s.actors,(_min,max)=>max);s.combat.outcome='won';s.phase='combat';finishCombatStep(s)
 assert.equal(s.phase,'explore');assert.equal(s.combat,undefined);assert.equal(s.campaign!.completed.length,1)
 assert.ok(sceneActions(s,s.floor).some(a=>a.id.startsWith('travel:')))
 for(const [id,value]of Object.entries(hp))assert.equal(s.actors[id].hero.hp,value)
})

test('RU/EN travel and finale declarations propose only authoritative currently available routes',async()=>{
 for(const locale of ['ru-RU','en-US'] as const){
  const s=scene(config('noir',locale)),actions=sceneActions(s,s.floor),route=actions.find(a=>a.id.startsWith('travel:'))!
  const input={scene:s.gm,locale,offline:true,actions,text:route.label}
  assert.equal((await proposeTableAction(input) as {action:string}).action,route.id)
  assert.equal((await proposeTableAction({...input,text:(locale==='ru-RU'?'Я иду в ':'I go to ')+route.label.replace(/^[^:]+:\s*/, '')}) as {action:string}).action,route.id)
  assert.ok('clarification' in await proposeTableAction({...input,text:locale==='ru-RU'?'Я иду в секретный дворец':'I go to a hidden palace'}))
 }
})

type Store=ReturnType<typeof openStore>
type TablePacket=Parameters<Store['table']['handle']>[0]
for(const mode of ['shared_device','multi_device'] as const)test(`${mode}: four actual seats traverse five locations and retain exact world, heroes and plans across SQLite close/reopen`,async()=>{
 const dir=resolve('.local/alpha4/campaign-tests',new Date().toISOString().replaceAll(':','-')+'-'+randomUUID());mkdirSync(dir,{recursive:true,mode:0o700})
 const file=resolve(dir,'campaign.sqlite');let store=openStore(file)
 const campaign=randomUUID(),players=heroes.map(()=>randomUUID()),tokens:string[]=[],base=config('noir','en-US')
 let version=0
 const packet=(type:string,seat=1,extra:Partial<TablePacket>={}):TablePacket=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat-1],turn_id:randomUUID(),state_version:version,seat_token:mode==='shared_device'?tokens[0]:tokens[seat-1],...(mode==='shared_device'?{seat_index:seat as 1|2|3|4}:{}),...extra})
 try{
  const created=await store.table.create(packet('SESSION_CREATE',1,{table_mode:mode,player_count:4,offline:true,config:base}));tokens[0]=created.seat_token
  assert.ok(!('seed' in created.config))
  if(mode==='multi_device')for(let seat=2;seat<=4;seat++){const joined=await store.table.handle(packet('SEAT_JOIN',seat,{invite_code:created.invite_code}));tokens[seat-1]=joined.seat_token!}
  for(let seat=1;seat<=4;seat++){await store.table.handle(packet('SEAT_READY',seat,{hero:heroes[seat-1]}));version++}
  await store.table.handle(packet('TABLE_START'));version++
  const initial=store.table.project(campaign,players[0]),identities=initial.seats.map(s=>({id:s.player_id,hp:s.hp,max:s.max_hp,class:s.class_id,name:s.hero_name}))
  const visited=new Set([initial.campaign!.current.id]);let steps=0
  while(visited.size<5&&steps++<40){
   const view=store.table.project(campaign,players[0]),routes=view.campaign!.routes
   const route=routes.find(r=>!visited.has(r.target))??routes[steps%routes.length]
   const seat=view.seats.findIndex(s=>s.player_id===view.turn_floor)+1
   const command=packet('TABLE_ACTION',seat,{action:route.id});await store.table.handle(command);version++
   if(mode==='shared_device'){
    const pending=store.table.project(campaign,players[0]).plans!.find(p=>p.action===route.id)!
    assert.ok(pending);assert.equal(store.table.project(campaign,players[0]).campaign!.current.id,view.campaign!.current.id)
    await store.table.handle(packet('STAKE_CONFIRM',seat,{proposal_id:pending.id,accept:true}));version++
   }
   visited.add(store.table.project(campaign,players[0]).campaign!.current.id)
  }
  assert.ok(visited.size>=5)
  const floorView=store.table.project(campaign,players[0]),pendingSeat=floorView.seats.findIndex(s=>s.player_id===floorView.turn_floor)+1
  await store.table.handle(packet('TABLE_PROPOSE',pendingSeat,{text:'I inspect the evidence'}));version++
  const owner=mode==='shared_device'?players[0]:players[pendingSeat-1]
  const pending=store.table.project(campaign,owner)
  assert.ok(mode==='shared_device'?pending.plans!.length===1:pending.proposal,'a real unconfirmed approach is pending before reopen')
  const before=store.table.project(campaign,players[0]);store.close();store=openStore(file)
  const after=store.table.project(campaign,players[0]);assert.deepEqual(after,before)
  assert.deepEqual(store.table.project(campaign,owner),pending,'the unconfirmed approach retains exact ownership and stakes')
  assert.deepEqual(after.seats.map(s=>({id:s.player_id,hp:s.hp,max:s.max_hp,class:s.class_id,name:s.hero_name})),identities)
  assert.equal(after.campaign!.visited.length,visited.size);assert.ok(after.campaign!.front.clock>0)
  assert.equal(after.seats.length,4);assert.ok(!JSON.stringify(after.campaign).includes('secret'))
  // A prior-release row without campaign is projected unchanged and is not silently migrated.
  store.close();const db=new Database(file);const row=db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string},old:Scene=JSON.parse(row.state);delete old.campaign
  db.prepare('UPDATE campaigns SET state=? WHERE id=?').run(JSON.stringify(old),campaign);db.close();store=openStore(file)
  assert.equal(store.table.project(campaign,players[0]).campaign,undefined)
  console.log(JSON.stringify({proof:'retained-campaign-sqlite',mode,locations:visited.size,seats:4,reopen:'exact',database:file}))
 }finally{store.close()}
})
