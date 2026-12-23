import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import Database from 'better-sqlite3'
import {makeScene,createActor,sceneActions,resolveExploration,type Scene} from '../src/table-scene.ts'
import {tableAmbientLight,tableSight} from '../src/table-visibility.ts'
import {proposeTableAction} from '../src/table-intent.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import {openStore} from '../src/store.ts'
import type {Config} from '../src/contract.ts'
const cfg:Config={locale:'en-US',setting:'fantasy',strictDnd2024:true,heroName:'',archetype:'STRIKER',tone:'heroic',worldPrompt:'A frontier town',lines:'',veils:''}
const hero=(name:string,speciesId='human')=>({heroName:name,playerRealName:'QA '+name,classId:'fighter' as const,speciesId,backgroundId:'soldier'})
function fixture(light?:'bright'|'dim'|'darkness',species='human'){
 const c={...cfg,worldId:randomUUID()};c.worldRoster=buildWorldRoster(c,c.worldId)
 const s=makeScene(c,1,true);s.actors={one:createActor(s,hero('North',species)),two:createActor(s,hero('South'))};s.phase='explore';s.floor='one'
 const node=s.campaign!.graph.nodes.find(n=>n.id===s.campaign!.current)!;node.lighting=light
 return s
}
const noRoll=()=>{throw new Error('No die is legal for this outcome')}
function act(s:Scene,action:string,faces=[20,1]){let calls=0;resolveExploration(s,['one','two'],s.floor,action,()=>faces[calls++]);return calls}

test('authoritative party graph, clock, real darkvision range and Blinded determine sight without fabricating light',()=>{
 const s=fixture('darkness');s.actors.one.graph.find(n=>n.id===s.campaign!.current)!.lighting='bright'
 assert.equal(tableSight(s,'one').visible,false);assert.equal(tableAmbientLight(s,'one'),'darkness')
 const elf=fixture('darkness','elf');assert.equal(tableSight(elf,'one').visible,true);assert.equal(tableSight(elf,'one').effectiveLight,'Dim');assert.equal(tableSight(elf,'one').disadvantage,true)
 const range=elf.actors.one.pilot!.sheet.originMechanics.darkvisionFt
 assert.equal(tableSight(elf,'one',range+1).visible,false)
 elf.actors.one.hero.conditions=['Blinded'];assert.equal(tableSight(elf,'one').visible,false)
 const night=fixture();night.actors.one.minutes=1200;assert.equal(tableAmbientLight(night,'one'),'darkness')
 night.actors.one.minutes=480;assert.equal(tableAmbientLight(night,'one'),'bright')
 night.actors.one.config.setting='cyberpunk';night.actors.one.minutes=1200;assert.equal(tableAmbientLight(night,'one'),'dim')
})

test('only actual unexpired placed party sources illuminate immediate exploration, preserving bright and dim radii',()=>{
 const s=fixture('darkness'),node=s.campaign!.current,minute=s.actors.one.minutes
 s.actors.two.environment={lights:{[node]:{kind:'torch',expiresAt:minute+60,brightFt:20,dimFt:20}}}
 assert.equal(tableSight(s,'one',20).light,'bright');assert.equal(tableSight(s,'one',25).light,'dim');assert.equal(tableSight(s,'one',45).visible,false)
 assert.equal(s.actors.one.environment,undefined)
 s.actors.one.minutes=minute+60;assert.equal(tableSight(s,'one').visible,false)
})

test('dim light affects only sight Perception; hearing and INT Investigation retain their own ordinary checks',()=>{
 for(const [action,count] of [['look',2],['listen',1],['inspect',1]] as const){const s=fixture('dim');s.actors.one.hero.stats.int=18;s.actors.one.hero.stats.wis=8
  assert.equal(act(s,action),count);const observation=s.observations!.one.at(-1)!
  assert.match(observation,action==='inspect'?/\+4 =/:/-1 =/)
  assert.equal(s.lastPublicRoll,undefined);assert.doesNotMatch(s.gm,/d20|\[20|Nothing conclusive|trace beside/)
 }
})

test('Help and dim-light disadvantage cancel, including darkness perceived as dim by real darkvision',()=>{
 for(const [light,species] of [['dim','human'],['darkness','elf']] as const){
  const s=fixture(light,species);s.actors.two.hero.skillProficiencies=['perception'];s.floor='two'
  assert.equal(act(s,'help'),0);assert.equal(s.floor,'one');assert.equal(s.help?.skill,'perception')
  assert.equal(act(s,'look'),1);assert.ok(s.privateRoutes!.one);assert.equal(s.help,undefined)
 }
 const normal=fixture('bright');normal.help={ally:'one',skill:'perception'};assert.equal(act(normal,'look'),2)
})

test('darkness and Blinded make sight fail privately without a die, false DC, public die or threat penalty',()=>{
 for(const blind of [false,true]){const s=fixture(blind?'bright':'darkness');if(blind)s.actors.one.hero.conditions=['Blinded']
  s.help={ally:'one',skill:'perception'};s.lastPublicRoll={id:'old',faces:[20]};const clock=s.campaign!.front.clock
  const offer=sceneActions(s,'one').find(a=>a.id==='look')!;assert.match(offer.detail!,/fails without a roll/);assert.doesNotMatch(offer.detail!,/DC/)
  resolveExploration(s,['one','two'],'one','look',noRoll)
  assert.match(s.observations!.one[0],/failed without a roll/);assert.doesNotMatch(s.observations!.one[0],/d20|DC/)
  assert.equal(s.observations!.two,undefined);assert.equal(s.privateRoutes?.one,undefined);assert.equal(s.lastPublicRoll,undefined)
  assert.equal(s.campaign!.front.clock,clock);assert.equal(s.alarm,0);assert.equal(s.floor,'two');assert.equal(s.help,undefined)
  assert.doesNotMatch(s.gm,/failed|Blinded|cannot|d20/)
 }
})

test('successful visual clues remain private until explicit reveal and survive JSON recovery',()=>{
 const s=fixture('bright');act(s,'look');const clue=s.privateRoutes!.one,loaded=JSON.parse(JSON.stringify(s)) as Scene
 assert.equal(loaded.privateRoutes!.one,clue);assert.equal(loaded.solution,undefined)
 assert.equal(sceneActions(loaded,'two').some(a=>a.id==='reveal'),false);assert.ok(!JSON.stringify(loaded.gm).includes(clue))
 loaded.floor='one';act(loaded,'reveal');assert.equal(loaded.solution,clue);assert.ok(loaded.gm.includes(clue))
})

test('combat receives actual authored or clock-derived ambient, without treating a local torch as whole-board brightness',()=>{
 for(const light of ['dim','darkness',undefined] as const){const s=fixture(light);for(const actor of Object.values(s.actors))actor.minutes=1200
  s.actors.one.environment={lights:{[s.campaign!.current]:{kind:'torch',expiresAt:1260,brightFt:20,dimFt:20}}}
  assert.equal(tableSight(s,'one').light,'bright');act(s,'encounter')
  assert.equal(s.combat!.tacticalScene!.lighting,light??'darkness')
 }
})

test('explicit RU/EN visual intentions use only an offered look action; mechanism analysis and hearing stay distinct',async()=>{
 const s=fixture('dim'),actions=sceneActions(s,'one'),before=JSON.stringify(s)
 const input={locale:'en-US' as const,scene:s.gm,actions,offline:true}
 for(const text of ['Оглядываюсь','Осматриваюсь','Смотрю вокруг','Ищу глазами следы','I look around','I search visually','I search with my eyes','I scan the surroundings']){
  const result=await proposeTableAction({...input,text});assert.ok('action'in result,text);assert.equal(result.action,'look');assert.match(result.stake,/sight-based/)
 }
 for(const [text,action] of [['Осматриваю механизм','inspect'],['I investigate the mechanism','inspect'],['I listen carefully','listen']]){
  const result=await proposeTableAction({...input,text});assert.ok('action'in result,text);assert.equal(result.action,action)
 }
 for(const text of ['Не смотрю вокруг','I look around or listen','I look around and inspect the gate','I look around?'])assert.ok('clarification'in await proposeTableAction({...input,text}))
 assert.ok('clarification'in await proposeTableAction({...input,text:'I look around',actions:actions.filter(a=>a.id!=='look')}))
 assert.equal(JSON.stringify(s),before)
})

for(const mode of ['shared_device','multi_device'] as const)for(const locale of ['ru-RU','en-US'] as const)test(`retained table sight ${mode} ${locale}: private no-roll failure, dim check, restart and replay`,async()=>{
 const dir=resolve('.local/table-visibility',randomUUID());mkdirSync(dir,{recursive:true});const file=resolve(dir,'table.sqlite')
 let store=openStore(file),version=0;const campaign=randomUUID(),players:string[]=[randomUUID(),randomUUID()],tokens:string[]=[]
 type Packet=Parameters<typeof store.table.handle>[0]
 const packet=(type:string,seat=0,extra:Partial<Packet>={}):Packet=>({type,campaign_id:campaign,player_id:mode==='shared_device'?players[0]:players[seat],seat_token:mode==='shared_device'?tokens[0]:tokens[seat],turn_id:randomUUID(),state_version:version,...(mode==='shared_device'&&type!=='SEAT_RESUME'?{seat_index:seat+1 as 1|2}:{}),...extra})
 const send=async(type:string,seat=0,extra:Partial<Packet>={})=>{const result=await store.table.handle(packet(type,seat,extra));version=store.table.project(campaign,players[0]).state_version;return result}
 const read=()=>{const db=new Database(file,{readonly:true});try{return JSON.parse((db.prepare('SELECT state FROM campaigns WHERE id=?').get(campaign) as {state:string}).state) as Scene}finally{db.close()}}
 const created=await store.table.create(packet('SESSION_CREATE',0,{offline:true,player_count:2,table_mode:mode,config:{...cfg,locale}}));tokens[0]=created.seat_token
 if(mode==='multi_device')tokens[1]=(await send('SEAT_JOIN',1,{invite_code:created.invite_code,locale})).seat_token!
 else players[1]=store.table.project(campaign,players[0]).seats[1].player_id
 try{
  for(let seat=0;seat<2;seat++)await send('SEAT_READY',seat,{hero:hero(seat?'South':'North')})
  await send('TABLE_START');const s=read();s.campaign!.graph.nodes.find(n=>n.id===s.campaign!.current)!.lighting='darkness'
  store.close();const setup=new Database(file);setup.pragma('journal_mode=PERSIST');setup.pragma('temp_store=MEMORY');setup.prepare('UPDATE campaigns SET state=? WHERE id=?').run(JSON.stringify(s),campaign);setup.close();store=openStore(file)
  await send('TABLE_PROPOSE',0,{text:locale==='ru-RU'?'Смотрю вокруг':'I look around'})
  const proposed=read(),plan=proposed.shared?.plans[0]??proposed.proposal!;assert.equal(plan.action,'look');assert.equal(proposed.observations?.[players[0]],undefined)
  const commit=packet('STAKE_CONFIRM',0,{proposal_id:plan.id,accept:true});await store.table.handle(commit);version=store.table.project(campaign,players[0]).state_version
  const after=read();assert.match(after.observations![players[0]][0],locale==='ru-RU'?/без броска/:/without a roll/)
  assert.equal(after.lastPublicRoll,undefined);assert.equal(after.observations![players[1]],undefined)
  const publicView=store.table.project(campaign,players[0]);assert.doesNotMatch(publicView.gm,/d20|without a roll|без броска/)
  if(mode==='shared_device'){assert.deepEqual(publicView.observations,[])}else{assert.ok(publicView.observations.length);assert.deepEqual(store.table.project(campaign,players[1]).observations,[])}
  store.close();store=openStore(file);await send('SEAT_RESUME');assert.deepEqual(read(),after)
  assert.equal((await store.table.handle(commit)).result,'duplicate');assert.deepEqual(read(),after)
  const dim=read();dim.campaign!.graph.nodes.find(n=>n.id===dim.campaign!.current)!.lighting='dim'
  store.close();const change=new Database(file);change.pragma('journal_mode=PERSIST');change.pragma('temp_store=MEMORY');change.prepare('UPDATE campaigns SET state=? WHERE id=?').run(JSON.stringify(dim),campaign);change.close();store=openStore(file)
  await send('TABLE_PROPOSE',1,{text:locale==='ru-RU'?'Ищу глазами следы':'I search visually'})
  const pending=read(),dimPlan=pending.shared?.plans[0]??pending.proposal!;assert.equal(dimPlan.action,'look')
  await send('STAKE_CONFIRM',1,{proposal_id:dimPlan.id,accept:true});const rolled=read(),observation=rolled.observations![players[1]].at(-1)!
  assert.match(observation,/d20 \[\d+, \d+\]/);assert.equal(rolled.lastPublicRoll,undefined);assert.doesNotMatch(rolled.gm,/d20/)
  if(mode==='multi_device')assert.equal(store.table.project(campaign,players[0]).observations.length,1)
  writeFileSync(resolve(dir,'report.json'),JSON.stringify({status:'pass',mode,locale,workflow:'Create/start, isolated retained darkness, real natural-language look proposal/confirm automatic private failure, reopen/resume/dedupe, isolated dim scene and real two-d20 private Perception',boundary:'Private projection and store exercised. Browser, voice, device and owner acceptance not exercised.'},null,2))
 }finally{store.close()}
})
