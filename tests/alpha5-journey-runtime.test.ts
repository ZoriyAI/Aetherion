import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createGame,elapseWorldMinutes,legalActions} from '../src/game.ts'
import {startSession,sessionAct,sessionView,type Session} from '../src/session.ts'
import {campaignMarketCount} from '../src/campaign-market.ts'
import {localLight} from '../src/campaign-environment.ts'
const cfg={heroName:'Эра',locale:'ru-RU',setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',archetype:'STRIKER',classId:'fighter',speciesId:'human',backgroundId:'soldier',strictDnd2024:true} as const
const high=(_:number,n:number)=>n
const make=()=>startSession(createGame({...cfg},high))
const none=()=>{throw Error('Unexpected random draw')}
const ids=(g:Session)=>sessionView(g).actions.map(a=>a.id)
const next=(g:Session,id:string)=>sessionAct(g,id,undefined,none)
test('clear jump spends movement, no d20, no aiming or additional acceptance; old saves never invent a hazard',()=>{
 const g=make(),legacy={...g,crossing:undefined}
 assert.ok(!ids(legacy).includes('crossing:inspect'))
 assert.ok(!ids(startSession(createGame({...cfg,gravityG:0}))).includes('crossing:inspect'))
 const v=next(g,'crossing:inspect')
 assert.ok(ids(v).includes('crossing:running'))
 assert.equal(sessionView(v).crossing?.spanFeet,8)
 assert.throws(()=>next(v,'travel:archive'))
 assert.equal(sessionAct(v,'say','Прыгаю с разбега',none).node,'archive')
 const done=next(JSON.parse(JSON.stringify(v)),'crossing:running')
 assert.equal(done.minutes,g.minutes+5)
 assert.equal(done.crossing?.kind,'crossed')
 assert.equal(done.lastRoll,undefined)
 assert.equal(g.crossing?.kind,'nearby')
 assert.throws(()=>next(done,'crossing:running'))
})
test('fall reaction precedes damage; restored d20 cannot be replaced, decline draws only 2d6',()=>{
 const g=next(next(make(),'crossing:inspect'),'crossing:drop')
 assert.ok(!ids(g).some(id=>id.startsWith('pilot:')||id.startsWith('travel:')))
 const log:number[]=[],draw=(lo:number,hi:number)=>{log.push(hi);return hi===20?20:3}
 const pending=sessionAct(g,'crossing:athletics',undefined,draw)
 assert.deepEqual(log,[20])
 assert.deepEqual(legalActions(pending).map(a=>a.id),ids(pending))
 const done=sessionAct(JSON.parse(JSON.stringify(pending)),'roll',undefined,draw)
 assert.deepEqual(log,[20,6,6])
 assert.equal(done.hero.hp,g.hero.hp-3)
 assert.ok(done.hero.conditions.includes('Prone'))
 assert.deepEqual(done.lastRoll?.dice?.map(d=>d.value),[3,3])
 assert.equal(done.lastRoll?.test,undefined)
 assert.equal(sessionView(done).crossing,undefined)
 const decline=sessionAct(g,'crossing:decline',undefined,draw)
 assert.deepEqual(log,[20,6,6,6,6])
 assert.equal(decline.hero.hp,g.hero.hp-6)
 assert.equal(decline.lastRoll?.purpose,'damage')
 assert.throws(()=>next(done,'crossing:decline'))
})
test('Strength and available movement gate both choices; returning to quay consumes no die',()=>{
 const g=make();g.hero.exhaustion=5
 const decision=next(g,'crossing:inspect')
 assert.ok(!ids(decision).includes('crossing:running'))
 assert.equal(next(decision,'crossing:detour').crossing?.kind,'nearby')
})
test('real shop lamp + Oil + Tinderbox; local 15/45 ft light lasts 6 h, no duplicated lamp or fuel on reload',()=>{
 let g=make()
 for(const id of ['travel:market','market:open','market:buy:lamp','market:buy:tinderbox','market:buy:oil','market:back'])g=sessionAct(g,id,undefined,high)
 elapseWorldMinutes(g,19*60-g.minutes)
 assert.equal(localLight(g).light,'darkness')
 g=next(g,'light:lamp')
 assert.equal(campaignMarketCount(g,'lamp'),0)
 assert.equal(campaignMarketCount(g,'oil'),0)
 assert.equal(localLight(g,15).light,'bright')
 assert.equal(localLight(g,16).light,'dim')
 assert.equal(localLight(g,45).light,'dim')
 assert.equal(localLight(g,46).light,'darkness')
 g=JSON.parse(JSON.stringify(g))
 elapseWorldMinutes(g,359)
 assert.equal(localLight(g).source,'lamp')
 assert.throws(()=>next(g,'light:recover'))
 elapseWorldMinutes(g,1)
 assert.equal(localLight(g).source,undefined)
 g=next(g,'light:recover')
 assert.equal(campaignMarketCount(g,'lamp'),1)
 assert.throws(()=>next(g,'light:recover'))
 assert.throws(()=>next(g,'light:lamp'))
})
