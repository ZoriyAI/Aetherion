import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveWorldCommand} from '../src/world-intent.ts'
import {buildWorldRoster} from '../src/world-roster.ts'
import {createClassBalanceAdapter,seededRng} from '../scripts/live-balance.ts'
import {sessionView,type Session} from '../src/session.ts'
import type {Action,Config} from '../src/contract.ts'
import type {WorldRoster} from '../src/world-contract.ts'

const config:Config={locale:'en-US',setting:'fantasy',heroName:'Identity',archetype:'STRIKER',tone:'heroic',worldPrompt:'',lines:'',veils:''}
const base=buildWorldRoster(config,'weapon-identity')
const worlds=[['Longsword','Longbow'],['Vibroblade','Rail Carbine'],['Клинок рассвета','Лучевой карабин']]
for(const [sword,bow] of worlds)test(`BUG-01: canonical attack identity survives renamed world ${sword}`,()=>{
 const roster:WorldRoster={...base,lexicon:[{canonicalId:'item:longsword',diegeticName:sword,description:'',aliases:[]},{canonicalId:'item:longbow',diegeticName:bow,description:'',aliases:[]}]}
 const actions:Action[]=[{id:'attack',label:`Attack (${bow})`,weaponId:'longsword'}]
 assert.deepEqual(resolveWorldCommand(`attack with ${sword}`,roster,actions),{id:'attack'})
 assert.deepEqual(resolveWorldCommand(`shoot ${bow}`,roster,actions),{error:'unavailable_spell'})
 assert.deepEqual(resolveWorldCommand(`use ${bow}`,roster,actions),{error:'unavailable_spell'})
 assert.deepEqual(resolveWorldCommand(`attack with ${sword}`,roster,[{id:'attack',label:`Attack (${sword})`}]),{error:'clarification'})
 assert.deepEqual(resolveWorldCommand('attack',roster,actions),{id:'attack'})
 assert.deepEqual(resolveWorldCommand('Атакую',roster,actions),{id:'attack'})
 assert.deepEqual(resolveWorldCommand('attack',roster,[]),{error:'clarification'})
 assert.deepEqual(resolveWorldCommand(`attack with ${sword}`,roster,[{...actions[0]!,weaponId:'longbow'}]),{error:'unavailable_spell'})
 assert.deepEqual(resolveWorldCommand('attack with unknown weapon',roster,actions),{error:'clarification'})
})
test('live solo actions publish equipped mechanical weapon identity across locale and equipment changes',()=>{
 for(const locale of ['ru-RU','en-US'] as const){
  const game=createClassBalanceAdapter('fighter',3,'low',true,true).create(seededRng(774)) as Session
  game.config.locale=locale
  game.enemy!.zone=0
  game.pilot!.sheet.equipment!.weapon='greatsword'
  assert.equal(sessionView(game).actions.find(a=>a.id==='attack')?.weaponId,'greatsword')
  game.pilot!.sheet.equipment!.weapon='longsword'
  assert.equal(sessionView(game).actions.find(a=>a.id==='attack')?.weaponId,'longsword')
  game.pilot!.sheet.equipment!.weapon=null
  assert.equal(sessionView(game).actions.find(a=>a.id==='attack')?.weaponId,'unarmed')
 }
})

test('a world potion gets its Bonus Action marker from the turn, regardless of label',async()=>{
 const {projectWorldView}=await import('../src/world-display.ts')
 for(const locale of ['ru-RU','en-US'] as const){
  const game=createClassBalanceAdapter('fighter',3,'low',true,true).create(seededRng(775)) as Session
  game.config.locale=locale
  game.inventory.potion=1
  game.bonusUsed=false
  const view=sessionView(game)
  const action=view.actions.find(a=>a.id==='potion')
  assert.ok(action)
  assert.equal(action.economy,'bonus')
  const roster:WorldRoster={...base,lexicon:[{canonicalId:'item:potion',diegeticName:'Vita',description:'',aliases:[]}]}
  const display=(economy:Action['economy'],label:string)=>projectWorldView({...view,actions:[{...action,economy,label}]},roster).actions[0].label
  assert.equal(display(action.economy,'Δ-17'),locale==='ru-RU'?'Vita · бонус':'Vita · bonus')
  assert.equal(display('action','bonus · бонус'),'Vita')
 }
})
