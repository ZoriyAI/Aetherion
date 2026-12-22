import type {Game} from './game.ts'
import type {Ability} from './classes.ts'
import {modifier,proficiency} from '../packages/rules-engine/index.ts'

/** Authored pilot adversaries. The encounter director owns HP, AC, attack, damage
 * and Dexterity. Save proficiencies and temperament belong to the actor sheet. */
export type Adversary = {
 role:'keeper'|'warden'|'sentry'
 abilities:Record<Ability,number>
 trained:Ability[]
 pb:number
 understandsParty:boolean
 sentient:boolean
 influenced?:boolean
 distracted?:boolean
}
export function adversary(role:Adversary['role'],level:number,dexMod:number):Adversary{
 const dex=10+2*dexMod
 const sheet={
  keeper:{str:16,dex,con:16,int:14,wis:16,cha:14},
  warden:{str:14,dex,con:14,int:10,wis:12,cha:10},
  sentry:{str:10,dex,con:10,int:3,wis:8,cha:3}
 }[role]
 return {role,abilities:sheet,trained:role==='keeper'?['wis','con']:role==='warden'?['str']:[],
  pb:proficiency(level),understandsParty:role!=='sentry',sentient:role!=='sentry'}
}
export function actor(g:Game,side=g.combatTarget){
 const e=g.enemy
 if(!e)throw new Error('No active encounter')
 const current=side==='minion'?e.minion:e
 if(!current)throw new Error('Missing target')
 // Alpha.1 snapshots had no actor. Derive their sheet from the saved encounter.
 return current.actor??adversary(side==='minion'?'sentry':e.difficulty==='boss'?'keeper':'warden',g.hero.level,e.dexMod??0)
}
export function targetSaveBonus(g:Game,ability:Ability){
 const target=actor(g)
 return modifier(target.abilities[ability])+(target.trained.includes(ability)?target.pb:0)
}
export function distraction(g:Game){
 const target=actor(g)
 return {available:target.sentient&&target.understandsParty&&!target.influenced,
  dc:Math.max(15,12+target.pb+modifier(target.abilities.wis))}
}

