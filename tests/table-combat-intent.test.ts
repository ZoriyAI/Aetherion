import test from 'node:test'
import assert from 'node:assert/strict'
import {matchCombatAction} from '../src/table-combat-intent.ts'
import type {Action} from '../src/contract.ts'
const targets=[{id:'foe',name:'Sentinel',side:'enemy'}]
test('BUG-11 structured mismatches reject exact labels and ordinary target commands',()=>{
 const actions:Action[]=[{id:'attack:foe',weaponId:'longbow',label:'Attack Sentinel'}]
 assert.equal(matchCombatAction('Attack Sentinel',actions,targets,'hero',{weapon:'longsword'}),undefined)
 assert.equal(matchCombatAction('Attack Sentinel',actions,targets,'hero',{weapon:'longbow'})?.id,'attack:foe')
 assert.equal(matchCombatAction('hit Sentinel',actions,targets,'hero',{weapon:'longsword'}),undefined)
})
test('canonical weapon identities authorize synonyms without trusting translated action labels',()=>{
 for(const weapon of ['longsword','unarmed'] as const){
  const actions=[{id:'attack:foe',weaponId:weapon,label:'Unrelated presentation'}]
  const equipment={weapon:weapon==='unarmed'?'Unarmed Strike':'Vibroblade',weaponId:weapon}
  for(const suffix of weapon==='unarmed'?['with fists','кулаком']:['with longsword','with sword','мечом','with Vibroblade'])
   assert.equal(matchCombatAction(`attack Sentinel ${suffix}`,actions,targets,'hero',equipment)?.id,'attack:foe',suffix)
  assert.equal(matchCombatAction('attack Sentinel with bow',actions,targets,'hero',equipment),undefined)
 }
})
test('missing mechanical metadata never authorizes a named weapon from its UI label',()=>{
 const actions=[{id:'attack:foe',label:'Attack Sentinel · Longsword'}]
 assert.equal(matchCombatAction('attack Sentinel with sword',actions,targets,'hero'),undefined)
 assert.equal(matchCombatAction('attack Sentinel',actions,targets,'hero')?.id,'attack:foe')
})

test('attack labels cannot redirect another target or alias an unrelated action',()=>{
 const people=[...targets,{id:'mage',name:'Mage',side:'enemy'}]
 for(const label of ['Attack Mage','end turn','Cast fireball on Mage']){
  const actions:Action[]=[{id:'attack:foe',weaponId:'longsword',label}]
  assert.equal(matchCombatAction(label,actions,people,'hero'),undefined,label)
  assert.equal(matchCombatAction('attack Sentinel with sword',actions,people,'hero')?.id,'attack:foe')
 }
})

test('all action labels remain presentation and thrown intent validates declared weapon IDs',()=>{
 const people=[...targets,{id:'mage',name:'Mage',side:'enemy'}]
 for(const id of ['throw:foe','cast:fire-bolt:foe','dodge'])
  assert.equal(matchCombatAction('Attack Mage',[{id,label:'Attack Mage'}],people,'hero'),undefined)
 const actions:Action[]=[{id:'throw:foe',weaponId:'spear',label:'Unrelated presentation'}]
 for(const s of ['throw spear at Sentinel','метнуть копье в Sentinel','throw weapon at Sentinel','Метнуть оружие: Sentinel'])assert.equal(matchCombatAction(s,actions,people,'hero')?.id,'throw:foe',s)
 assert.equal(matchCombatAction('throw dagger at Sentinel',actions,people,'hero'),undefined)
})
