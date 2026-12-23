import test from 'node:test'
import assert from 'node:assert/strict'
import {createGame,modifier} from '../src/game.ts'
import {classToArchetype,CLASS_CATALOG,buildCharacter} from '../src/classes.ts'
import type {ClassId} from '../src/classes.ts'
import {expertiseAllowance,initPilot} from '../src/progression.ts'
import type {PilotState} from '../src/progression.ts'
import {startSession,sessionAct,sessionView} from '../src/session.ts'
import {deed,influence,societyView} from '../src/society.ts'
import type {Config} from '../src/contract.ts'

function hero(classId:ClassId,level=1){
 const config:Config={classId,archetype:classToArchetype(classId),heroName:'Правила',setting:'fantasy',tone:'heroic',locale:'ru-RU',worldPrompt:'',lines:'',veils:''}
 const game=createGame(config);game.hero.level=level
 return startSession(game)
}
const choose=(game:ReturnType<typeof hero>,classId:ClassId,skills:string[])=>skills.reduce((g,skill)=>sessionAct(g,`pilot:proficiency:${classId}:${skill}`),game)

test('Rogue chooses four skills and exactly two Expertise skills; actual checks use the same bonuses',()=>{
 let g=hero('rogue')
 assert.equal(Object.values(sessionView(g).skillSheet).filter(s=>s.expertise).length,0)
 g=choose(g,'rogue',['stealth','sleightOfHand','investigation','athletics'])
 assert.equal(sessionView(g).actions.some(a=>a.id.startsWith('pilot:proficiency:')),false)
 g=sessionAct(g,'pilot:expertise:rogue:stealth')
 g=sessionAct(g,'pilot:expertise:rogue:investigation')
 const v=sessionView(g)
 assert.deepEqual(g.hero.expertiseSkills,['stealth','investigation'])
 assert.deepEqual(Object.values(v.skillSheet).filter(s=>s.expertise).map(s=>s.id).sort(),['investigation','stealth'])
 assert.equal(v.skillSheet.sleight_of_hand.modifier,modifier(g.hero.stats.dex)+2)
 assert.equal(v.skillSheet.investigation.modifier,modifier(g.hero.stats.int)+4)
 assert.throws(()=>sessionAct(g,'pilot:expertise:rogue:sleightOfHand'),/unavailable/i)
 const queued=sessionAct(g,'search',undefined,lo=>lo)
 assert.equal(queued.pending?.bonus,v.skillSheet.investigation.modifier)
 const resumed=JSON.parse(JSON.stringify(g)) as typeof g
 assert.deepEqual(sessionView(resumed).skillSheet,v.skillSheet)
})

test('Expertise allowances use each published class level, including Ranger and Wizard exceptions',()=>{
 const counts:{classId:ClassId;level:number;count:number}[]=[
  {classId:'rogue',level:1,count:2},{classId:'rogue',level:5,count:2},{classId:'rogue',level:6,count:4},
  {classId:'bard',level:1,count:0},{classId:'bard',level:2,count:2},{classId:'bard',level:8,count:2},{classId:'bard',level:9,count:4},
  {classId:'ranger',level:1,count:0},{classId:'ranger',level:2,count:1},{classId:'ranger',level:8,count:1},{classId:'ranger',level:9,count:3},
  {classId:'wizard',level:1,count:0},{classId:'wizard',level:2,count:1},{classId:'fighter',level:20,count:0}
 ]
 for(const {classId,level,count} of counts)assert.equal(expertiseAllowance(buildCharacter({classId,level}),classId),count,`${classId} ${level}`)
 const multi=buildCharacter({classId:'bard',classes:[{classId:'bard',level:1},{classId:'rogue',level:6}]})
 assert.equal(expertiseAllowance(multi,'bard'),0)
 assert.equal(expertiseAllowance(multi,'rogue'),4)
})

test('Bard class selections, Expertise and Jack of All Trades affect the actual session sheet',()=>{
 let g=choose(hero('bard',2),'bard',['persuasion','performance','deception'])
 assert.equal(g.hero.jackOfAllTrades,true)
 assert.equal(sessionView(g).skillSheet.arcana.modifier,modifier(g.hero.stats.int)+1)
 g=sessionAct(g,'pilot:expertise:bard:persuasion')
 g=sessionAct(g,'pilot:expertise:bard:performance')
 assert.equal(sessionView(g).skillSheet.persuasion.modifier,modifier(g.hero.stats.cha)+4)
 assert.equal(sessionView(g).skillSheet.deception.modifier,modifier(g.hero.stats.cha)+2)
 g.hero.exhaustion=2
 const v=sessionView(g)
 assert.equal(v.skillSheet.arcana.modifier,modifier(g.hero.stats.int)+1-4)
 assert.equal(v.skillSheet.arcana.passive,10+v.skillSheet.arcana.modifier)
})

test('Wizard Scholar restricts Expertise to its allowed proficient skills',()=>{
 let g=choose(hero('wizard',2),'wizard',['insight','arcana'])
 const choices=sessionView(g).actions.filter(a=>a.id.startsWith('pilot:expertise:'))
 assert.deepEqual(choices.map(a=>a.id),['pilot:expertise:wizard:arcana'])
 assert.throws(()=>sessionAct(g,'pilot:expertise:wizard:insight'),/unavailable/i)
 g=sessionAct(g,'pilot:expertise:wizard:arcana')
 assert.equal(sessionView(g).skillSheet.arcana.expertise,true)
})

test('legacy pilot snapshots keep learned skills and request Expertise choices instead of granting all',()=>{
 const g=hero('rogue') as ReturnType<typeof hero>&{pilot:PilotState}
 delete g.pilot.skillSelections;delete g.pilot.expertiseSelections;delete g.pilot.inheritedSkills
 g.hero.skillProficiencies=['medicine','stealth','investigation'];g.hero.expertiseSkills=undefined
 const migrated=initPilot(g)
 assert.deepEqual(new Set(migrated.hero.skillProficiencies),new Set(g.hero.skillProficiencies))
 assert.deepEqual(migrated.hero.expertiseSkills,[])
 assert.ok(sessionView(migrated).actions.some(a=>a.id==='pilot:expertise:rogue:medicine'))
 assert.deepEqual(g.hero.expertiseSkills,undefined,'migration must not mutate source')
})

test('all twelve classes display their actual initial class saving proficiencies and six numerical totals',()=>{
 for(const {id,savingThrows} of CLASS_CATALOG){
  const g=hero(id),rules=sessionView(g).rules!
  assert.deepEqual(rules.saves,savingThrows,id)
  assert.equal(Object.keys(rules.saveBonuses!).length,6)
  for(const [ability,total] of Object.entries(rules.saveBonuses!))assert.equal(total,modifier(g.hero.stats[ability])+(savingThrows.includes(ability as typeof savingThrows[number])?2:0))
 }
})

test('standing starts indifferent independently of alignment; public standing and tags govern influence',()=>{
 const g=hero('bard')
 assert.deepEqual(societyView(g).factions.map(f=>[f.standing,f.attitude]),[[0,'Нейтралитет'],[0,'Нейтралитет'],[0,'Нейтралитет']])
 deed(g,{deedId:'help',category:'CHARITY_OR_SACRIFICE',targetFactionId:'order_light',magnitude:2,isPublic:true})
 assert.equal(influence(g,0).attitude,'Friendly')
 assert.equal(influence(g,0).advantageState,'Advantage')
 assert.equal(influence(g,1).attitude,'Indifferent')
 g.society!.social.reputationTags.push('OATHBREAKER')
 assert.equal(influence(g,0).advantageState,'Normal')
 g.society!.bounty=100
 assert.equal(influence(g,0).attitude,'Hostile')
 assert.equal(influence(g,0).advantageState,'Normal')
 g.society!.social.playerAlignment={moral:100,law:100}
 g.society!.bounty=0;g.society!.social.factionStandings.merchants=0
 assert.equal(influence(g,1).attitude,'Indifferent')
})

test('session lighting follows the actual hour and explicit magical light',()=>{
 const g=hero('wizard')
 assert.equal(sessionView(g).hour,8);assert.equal(sessionView(g).lightIcon,'sun')
 assert.equal(sessionView(g).light,'Дневной свет')
 g.minutes=22*60
 assert.equal(sessionView(g).lightIcon,'moon')
 assert.equal(sessionView(g).light,'Ночная темнота')
 g.buffs.light=true
 assert.equal(sessionView(g).lightIcon,'moon','An attack bonus is not illumination')
 g.environment={lights:{[g.node]:{kind:'magic',brightFt:20,dimFt:20,expiresAt:g.minutes+60}}}
 assert.equal(sessionView(g).lightIcon,'spark')
 assert.equal(sessionView(g).light,'Магический свет')
})

test('object checks use DC15, count Exhaustion once, and Inspiration rerolls after reveal without early effects',()=>{
 let g=hero('rogue')
 g=choose(g,'rogue',['stealth','sleightOfHand','investigation','athletics'])
 g.hero.exhaustion=1;g.node='archive'
 const expected=sessionView(g).skillSheet.sleight_of_hand.modifier
 g=sessionAct(g,'object:pick_lock',undefined,lo=>lo)
 assert.equal(g.pending?.dc,15);assert.equal(g.pending?.bonus,expected)
 const before=g.minutes
 g=sessionAct(g,'reveal-roll')
 assert.equal(g.lastRoll?.success,false)
 assert.equal(g.objects!.archive.locked,true);assert.equal(g.minutes,before)
 assert.ok(sessionView(g).actions.some(a=>a.id==='inspiration-reroll'))
 g=sessionAct(g,'inspiration-reroll',undefined,(_lo,hi)=>hi)
 assert.equal(g.hero.inspiration,false);assert.equal(g.lastRoll?.face,20)
 assert.equal(g.objects!.archive.locked,false);assert.equal(g.minutes,before+5)
 assert.equal(g.pending,undefined)
})

test('counterweight failure preserves its state, successful Strength check moves it once without free Inspiration',()=>{
 let g=hero('fighter');g.node='observatory';g.hero.inspiration=false
 g=sessionAct(g,'object:push',undefined,lo=>lo)
 assert.equal(g.pending?.dc,15);assert.equal(g.objects!.observatory.looted,undefined)
 g=sessionAct(g,'roll')
 assert.equal(g.lastRoll?.success,false);assert.equal(g.objects!.observatory.looted,undefined)
 assert.equal(g.hero.inspiration,false)
 g=sessionAct(g,'object:push',undefined,(_lo,hi)=>hi)
 g=sessionAct(g,'roll')
 assert.equal(g.lastRoll?.success,true);assert.equal(g.objects!.observatory.looted,true)
 assert.equal(g.hero.inspiration,false);assert.match(g.gm,/5 футов/)
 assert.throws(()=>sessionAct(g,'object:push'),/unavailable/i)
})
