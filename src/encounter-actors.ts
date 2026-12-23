import type {Game} from './game.ts'
import {boundSrdMonster,srdCreatureType,assertSrdOverlap} from './srd-mechanics.ts'
import type {Ability} from './classes.ts'
import {modifier,proficiency} from '../packages/rules-engine/index.ts'
import {CREATURE_TYPES,type CreatureType} from '../packages/rules-engine/events.ts'

export type CreatureIdentity={creatureType:CreatureType;source:string}
const authoredIdentities:Record<Adversary['role'],CreatureIdentity>={
 keeper:{creatureType:'Humanoid',source:'aetherion:authored-adversary/keeper'},
 warden:{creatureType:'Humanoid',source:'aetherion:authored-adversary/warden'},
 sentry:{creatureType:'Construct',source:'aetherion:authored-adversary/sentry'},
}
export function creatureIdentity(value:CreatureIdentity):CreatureIdentity{
 if(!CREATURE_TYPES.includes(value.creatureType)||!value.source?.trim())throw new RangeError('Creature identity requires a valid type and source')
 const entry=boundSrdMonster(value.source)
 if(entry)assertSrdOverlap(entry.slug,'creatureType',value.creatureType,srdCreatureType(entry))
 return {creatureType:entry?srdCreatureType(entry):value.creatureType,source:value.source}
}
/** Mechanical seed/roster data wins; diegetic names never determine a type. */
export function encounterIdentity(g:Game,role:Adversary['role']):CreatureIdentity{
 const seeded=g.config.seed?.encounters?.[role==='keeper'?'boss':role==='sentry'?'minion':'main']
 if(seeded)return creatureIdentity(seeded)
 const canonicalId=role==='sentry'?'monster:security_construct':`monster:${role}`
 const entry=g.config.worldRoster?.lexicon.find(e=>e.canonicalId===canonicalId)
 if(entry?.creatureType)return creatureIdentity({creatureType:entry.creatureType,source:`world-roster:${g.config.worldRoster!.ontology.worldId}/${canonicalId}`})
 return {...authoredIdentities[role]}
}

/** Authored pilot adversaries. The encounter director owns HP, AC, attack, damage
 * and Dexterity. Save proficiencies and temperament belong to the actor sheet. */
export type Adversary = {
 size:'Tiny'|'Small'|'Medium'|'Large'|'Huge'|'Gargantuan';
 athleticsProficient?:boolean;
 defenses?:import('../packages/rules-engine/damage.ts').DamageDefense
 creatureType?:CreatureType
 source?:string
 role:'keeper'|'warden'|'sentry'
 abilities:Record<Ability,number>
 trained:Ability[]
 pb:number
 understandsParty:boolean
 sentient:boolean
 influenced?:boolean
 distracted?:boolean
}
export function adversary(role:Adversary['role'],level:number,dexMod:number,identity:CreatureIdentity=authoredIdentities[role]):Adversary{
 const dex=10+2*dexMod
 const sheet={
  keeper:{str:16,dex,con:16,int:14,wis:16,cha:14},
  warden:{str:14,dex,con:14,int:10,wis:12,cha:10},
  sentry:{str:10,dex,con:10,int:3,wis:8,cha:3}
 }[role]
 const catalogSize=boundSrdMonster(identity.source)?.size;
 const size=(catalogSize?catalogSize[0].toUpperCase()+catalogSize.slice(1):'Medium') as Adversary['size'];
 return {...creatureIdentity(identity),size,role,abilities:sheet,trained:role==='keeper'?['wis','con']:role==='warden'?['str']:[],
  pb:proficiency(level),understandsParty:role!=='sentry',sentient:role!=='sentry'}
}
export function targetCreatureIdentity(g:Game,side=g.combatTarget):CreatureIdentity{
 const current=side==='minion'?g.enemy?.minion:g.enemy
 if(!current)throw new RangeError('Missing creature target')
 if(current.creatureType)return creatureIdentity({creatureType:current.creatureType,source:current.source??current.actor?.source??'aetherion:saved-encounter'})
 if(current.actor?.creatureType)return creatureIdentity({creatureType:current.actor.creatureType,source:current.actor.source??'aetherion:saved-actor'})
 return encounterIdentity(g,side==='minion'?'sentry':g.enemy!.difficulty==='boss'?'keeper':'warden')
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

