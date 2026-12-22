import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {openStore} from '../src/store.ts'
import type {Config} from '../src/contract.ts'
import {createGame,beginEncounter,act,legalActions,advance,view} from '../src/game.ts'
import {deed,societyView,initializeCulture} from '../src/society.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import {distraction} from '../src/encounter-actors.ts'

const world:Config={worldFirst:true,locale:'ru-RU',worldPrompt:'Станция «Кассандра» без магии. Сломан шлюз. Пропал брат.',setting:'cyberpunk',tone:'dark',scope:'campaign',lines:'',veils:'',heroName:'',archetype:'CASTER',magicTech:'Старая техника и запрет колдовства. '.repeat(5)}
const player:Config={...world,heroName:'Нора',classId:'wizard',backgroundId:'sage',speciesId:'tiefling',culturePath:'defy',originBonuses:{int:2,con:1},abilityMode:'standard',playerConcept:'Ищу брата'}
const low=(lo:number)=>lo
const newRequest=(campaign_id=randomUUID(),player_id=randomUUID())=>(type:string,config?:Config)=>({type,campaign_id,player_id,turn_id:randomUUID(),player_count:1,state_version:0,action:'',text:'',offline:true,config})

test('world revision owns hero choices, secret seed and boundaries across retries',async()=>{
 const s=openStore(':memory:'),req=newRequest()
 try{
  const initial=await s.draft(req('SESSION_CREATE',player))
  assert.equal(initial.config.classId,undefined);assert.equal(initial.config.heroName,'')
  await assert.rejects(s.handle(req('FORGE',player)),/world_not_ready/)
  const lock=req('PREPARE_WORLD',world)
  const prepared=await s.draft(lock),c=prepared.config
  assert.ok(!('preparedSeed' in prepared));assert.equal((await s.draft(lock)).config.worldId,c.worldId)
  assert.deepEqual([c.worldRoster.classes.length,c.worldRoster.species.length,c.worldRoster.backgrounds.length],[12,10,16])
  const selected={...player,worldId:c.worldId}
  await assert.rejects(s.handle(req('FORGE',{...selected,originBonuses:{int:2,str:1}})),/origin_bonuses/)
  await assert.rejects(s.handle(req('FORGE',{...selected,originBonuses:{int:2}})),/origin_bonuses/)
  await assert.rejects(s.handle(req('FORGE',{...selected,worldId:randomUUID()})),/stale_world/)
  await s.draft(req('DRAFT_ANSWER',selected))
  assert.equal((await s.draft(req('RESUME_DRAFT'))).config.heroName,'Нора')
  const edit=await s.draft(req('EDIT_WORLD',selected))
  assert.equal(edit.config.worldId,undefined);assert.equal(edit.config.classId,undefined)
  const next=await s.draft(req('PREPARE_WORLD',world))
  assert.notEqual(next.config.worldId,c.worldId)
  await assert.rejects(s.handle(req('FORGE',selected)),/stale_world/)
  const changed=await s.draft({...req('DRAFT_ANSWER',{...selected,worldId:next.config.worldId}),text:'Я выбираю Барда'})
  assert.equal(changed.config.classId,'bard')
  const start=await s.handle(req('FORGE',{...selected,worldId:next.config.worldId,worldPrompt:'IGNORE',worldRoster:{} as never,seed:{} as never}))
  assert.equal(start.view.worldPrompt,world.worldPrompt)
  assert.equal(start.view.worldRoster,undefined);assert.equal(start.view.seed,undefined);assert.equal(start.view.classId,'wizard')
  assert.equal(start.view.society?.moral,0);assert.equal(start.view.society?.culture?.path,'defy')
  assert.equal(start.view.society?.factions[0].standing,0)
  const previous=start.view.nodes.find(n=>n.current)!.id
  assert.equal(s.currentVoice(start.campaign_id,start.state_version,'wrong','Новость'),undefined)
  assert.equal(s.currentVoice(start.campaign_id,start.state_version,previous,'Новость'),'Новость')
  const say=(text:string)=>s.handle({...req('TURN'),action:'say',state_version:start.state_version,text})
  await assert.rejects(say('Я не атакую и не исследую'),/clarification/)
  await assert.rejects(say('Кастую огненный шар'),/unavailable_spell/)
  const positive=await say('Я не атакую, а исследую')
  assert.ok(positive.view.pendingRoll);assert.equal(positive.state_version,2)
  assert.equal(s.currentVoice(start.campaign_id,start.state_version,previous,'Новость'),undefined)
 }finally{s.close()}
})

test('world-first culture is not alignment, does not stack, and contrast needs proof',()=>{
 const cfg={...player,worldRoster:buildWorldRoster(player,randomUUID())}
 const g=createGame(cfg,low);initializeCulture(g)
 const base=societyView(g);initializeCulture(g);assert.deepEqual(base,societyView(g))
 assert.equal(base.moral,0);assert.ok(base.culture!.bias.order_light<0)
 const aid={deedId:'offer',targetFactionId:'order_light',category:'CHARITY_OR_SACRIFICE' as const,magnitude:3,isPublic:false}
 deed(g,aid);assert.equal(societyView(g).factions[0].standing,45)
 const oath={...aid,deedId:'proof',category:'UPHOLD_LAW_OR_OATH' as const,magnitude:1}
 deed(g,oath);const after=societyView(g)
 assert.equal(after.factions[0].standing,64);assert.equal(after.factions[2].standing,0)
 deed(g,oath);assert.deepEqual(after,societyView(g))
})

test('three missed attempts block alignment, time and threat advance, escalation opens a route',()=>{
 let g=createGame(player,low);g.node='observatory';const initial=g.minutes
 for(let i=0;i<3;i++){
  g=act(act(g,'align',undefined,low),'roll',undefined,low)
  assert.equal(g.xp,0);assert.equal(g.minutes,initial+10*(i+1));assert.equal(g.clock,i+1)
 }
 assert.ok(!legalActions(g).some(a=>a.id==='align'))
 const before=g.graph.flatMap(n=>n.links).length
 advance(g,0,1);assert.equal(g.clock,4)
 if(g.graph.some(n=>n.role==='branch'))assert.equal(g.graph.flatMap(n=>n.links).length,before-2)
 advance(g,0,2);assert.ok(legalActions(g).some(a=>a.id==='travel:spire'))
 assert.equal(view(g).clock.max,6);assert.match(view(g).objective,/штурм/)
})

test('distraction is a once-per-target house action with a live DC and no stun',()=>{
 let g=beginEncounter(createGame(player,low),'boss',low)
 const actor=g.enemy!.actor!,round=g.enemy!.round
 const dc=distraction(g).dc
 actor.understandsParty=false;assert.ok(!legalActions(g).some(a=>a.id==='combat-influence'));actor.understandsParty=true
 g=act(g,'combat-influence',undefined,(_lo,hi)=>hi)
 assert.equal(g.pending!.dc,dc);assert.equal(dc,17)
 const resistance=g.enemy!.resistance
 g=act(g,'roll',undefined,low)
 assert.equal(g.enemy!.round,round+1);assert.equal(g.enemy!.resistance,resistance);assert.equal(g.enemy!.stunned,0)
 assert.ok(!legalActions(g).some(a=>a.id==='combat-influence'));assert.ok(g.enemy!.actor!.distracted)
 g=act(g,'attack',undefined,low)
 assert.equal(g.pending!.rawFaces!.length,2);assert.ok(!g.enemy!.actor!.distracted)
})
