import test from 'node:test'
import assert from 'node:assert/strict'
import {forge,offlineWorld} from '../src/director.ts'
import {createPersonalArc} from '../src/personal-arcs.ts'
import {composeContext,isSpacePremise} from '../src/roster-context.ts'
import {buildWorldRoster,validateWorldRoster} from '../src/world-roster.ts'
import {localTableWorld} from '../src/table-world-content.ts'
import {createGame,applyWorldSeed} from '../src/game.ts'
import {startSession,sessionView} from '../src/session.ts'
import type {Config} from '../src/contract.ts'

const config=(worldPrompt:string,locale:Config['locale']='ru-RU'):Config=>({locale,worldPrompt,setting:'fantasy',tone:'heroic',heroName:'Test',archetype:'CASTER',classId:'wizard',speciesId:'human',backgroundId:'sage',abilityMode:'standard',strictDnd2024:true,worldFirst:true,lines:'',veils:''})
const fantasy=[
 ['ru-RU','Хочу героическую фэнтези кампанию в лунном парящем городе, где забытые звёзды говорят через стекло.'],
 ['en-US','I want a heroic fantasy campaign in a moonlit floating city where forgotten stars speak through glass.'],
 ['ru-RU','Хочу фэнтези о городе звёздных фонарей, где жители учатся понимать созвездия.'],
 ['en-US','I want a fantasy world where people learn magic beneath the stars.']
] as const
for(const [locale,prompt]of fantasy)test(`fantasy generation keeps celestial language distinct from space and hero goals: ${locale}: ${prompt}`,async()=>{
 const c=config(prompt,locale),ctx=composeContext(c,'celestial-test'),roster=buildWorldRoster(c,'celestial-test')
 assert.equal(isSpacePremise(prompt),false)
 assert.equal(ctx.industrial,false);assert.equal(ctx.fantasy,true)
 assert.doesNotMatch(ctx.identity,/хочу|want|campaign|кампани/iu)
 assert.doesNotThrow(()=>validateWorldRoster(roster))
 const potion=roster.lexicon.find(e=>e.canonicalId==='item:potion')!
 assert.match(potion.diegeticName,locale==='ru-RU'?/Целебный настой/u:/Healing draught/u)
 assert.doesNotMatch(potion.diegeticName,/аварийн|emergency|хочу|want/iu)
 const arc=createPersonalArc(c)
 assert.equal(arc.contract.motive,'personal-goal')
 assert.equal(arc.personal_goal,locale==='ru-RU'?'Осуществить личный замысел':'Fulfill the personal goal')
 const generated=await forge({...c,worldRoster:roster,worldId:'celestial-test'},{mode:'offline'})
 assert.equal(generated.worldPrompt,prompt)
 assert.doesNotMatch(JSON.stringify(generated.seed.front),/орбит|orbital/iu)
 assert.doesNotMatch(JSON.stringify(localTableWorld(c).front),/орбит|orbital/iu)
 // Run the generated seed and roster through the actual solo session projection.
 const live=sessionView(startSession(applyWorldSeed(createGame(generated),generated.seed)))
 assert.doesNotMatch(live.clock.name,/орбит|orbital/iu)
 assert.doesNotMatch(live.objective,/Хочу героическую|I want a heroic|I want a fantasy/u)
 assert.ok(live.inventory.some(item=>item.id==='potion'&&item.name.startsWith(potion.diegeticName)))
})

for(const [locale,prompt]of [
 ['ru-RU','Космическая экспедиция на звездолёте у орбитальной станции.'],
 ['ru-RU','Научная фантастика: межзвёздные корабли и станции.'],
 ['en-US','A science fiction expedition aboard a starship at an orbital station.'],
 ['en-US','Interstellar trade between space colonies.']
] as const)test(`actual science fiction retains space vocabulary: ${locale}: ${prompt}`,()=>{
 const c=config(prompt,locale),ctx=composeContext(c,'space-test'),roster=buildWorldRoster(c,'space-test')
 assert.equal(isSpacePremise(prompt),true);assert.equal(ctx.industrial,true);assert.equal(ctx.fantasy,false)
 assert.match(offlineWorld(c).front.title.en,/Orbital/)
 assert.doesNotThrow(()=>validateWorldRoster(roster))
 assert.match(roster.lexicon.find(e=>e.canonicalId==='item:potion')!.diegeticName,locale==='ru-RU'?/Аварийная доза/u:/Emergency dose/u)
})

test('negative space constraints remain binding and fantasy request fillers never become identity',()=>{
 for(const [locale,prompt]of [['ru-RU','Без космоса и орбитальных кораблей. Хочу фэнтези с лунными фонарями.'],['en-US','No space or orbital ships. I want fantasy with moonlit lanterns.']] as const){
  const c=config(prompt,locale),ctx=composeContext(c,'no-space')
  assert.equal(isSpacePremise(prompt),false);assert.equal(ctx.industrial,false)
  assert.doesNotMatch(ctx.identity,/хочу|want/iu)
  assert.doesNotMatch(offlineWorld(c).front.title.en,/Orbital/)
 }
})

test('terrestrial science fiction stays industrial without inventing an orbital threat',()=>{
 for(const prompt of ['Science fiction about future Earth cities. No space travel.','Научная фантастика о будущих земных городах. Без космоса.']){
  const c=config(prompt)
  assert.equal(isSpacePremise(prompt),false);assert.equal(composeContext(c,'earth').industrial,true)
  assert.doesNotMatch(offlineWorld(c).front.title.en,/Orbital/)
 }
})

test('genuine personal goals remain exact in RU/EN and explicit character concept takes priority',()=>{
 for(const [locale,goal]of [['ru-RU','Хочу спасти сестру'],['ru-RU','Я ищу украденную семейную грамоту'],['ru-RU','Хочу стать хранителем своего города'],['en-US','I want to rescue my sister'],['en-US','I seek the stolen family charter'],['en-US','I want my sister back']] as const){
  const c=config(`A world of ancient roads. ${goal}.`,locale)
  assert.equal(createPersonalArc(c).personal_goal,goal)
  assert.equal(createPersonalArc({...c,playerConcept:goal}).personal_goal,goal)
 }
 for(const [locale,prompt]of [['ru-RU','Не хочу спасти сестру. Хочу фэнтези кампанию.'],['en-US','I do not want to rescue my sister. I want a fantasy campaign.']] as const){
  const c=config(prompt,locale)
  assert.equal(createPersonalArc(c).personal_goal,locale==='ru-RU'?'Осуществить личный замысел':'Fulfill the personal goal')
 }
})
