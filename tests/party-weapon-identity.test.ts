import test from 'node:test'
import assert from 'node:assert/strict'
import {createGame} from '../src/game.ts'
import {startSession} from '../src/session.ts'
import {beginPartyCombat,partyCombatView} from '../src/party-combat.ts'
import {matchCombatAction} from '../src/table-combat-intent.ts'
import type {WeaponId} from '../src/character-equipment.ts'

for(const [locale,weaponName,targetName] of [['en-US','Longsword','Gate guard'],['en-US','Vibroblade','Station sentry'],['ru-RU','Лучевой меч','Дозорный']] as const)
 test(`BUG-11 real party menu canonical identity in ${weaponName}`,()=>{
  for(const weapon of ['longsword',null] as (WeaponId|null)[]){
   const hero=startSession(createGame({heroName:'Identity',classId:'fighter',archetype:'STRIKER',locale,setting:'fantasy',tone:'heroic',worldPrompt:'',lines:'',veils:'',strictDnd2024:true},lo=>lo))
   hero.pilot!.sheet.equipment!.weapon=weapon;hero.pilot!.sheet.equipment!.hands=1;hero.pilot!.sheet.abilities.dex=30
   const actors={hero},c=beginPartyCombat(actors,lo=>lo)
   c.positions.hero=0;c.positions['npc-guard']=5;c.profiles['npc-guard'].name=targetName
   c.profiles.hero.weapon.name=weapon?weaponName:'Unarmed Strike'
   const v=partyCombatView(c,actors,'hero'),attack=v.actions.find(a=>a.id==='attack:npc-guard')!
   assert.ok(attack);assert.equal(attack.weaponId,weapon??'unarmed');assert.equal(v.self.equipment.weaponId,weapon??'unarmed')
   const people=v.participants.map(p=>({id:p.id,name:p.name,side:p.side}))
   const pick=(s:string,actions=v.actions)=>matchCombatAction(s,actions,people,'hero',v.self.equipment)
   const snapshot=structuredClone({c,actors})
   assert.equal(pick(`attack ${targetName} ${weapon?`with ${weaponName}`:'with fists'}`)?.id,attack.id)
   if(weapon&&locale==='ru-RU')assert.equal(pick(`Атакую ${targetName} лучевым мечом`)?.id,attack.id)
   assert.equal(pick(`attack ${targetName} with bow`),undefined)
   const tampered=v.actions.map(a=>a.id===attack.id?{...a,weaponId:'longbow' as const}:a)
   assert.equal(pick(attack.label,tampered),undefined)
   assert.equal(pick(`attack ${targetName}`,tampered),undefined)
   assert.deepEqual({c,actors},snapshot,'speech proposal cannot spend or change state')
  }
 })
