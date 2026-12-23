/** Explicit PHB 2024 encounter equipment and prepared spell selections.
 * Authority: https://www.dndbeyond.com/sources/dnd/br-2024/character-classes
 * https://www.dndbeyond.com/sources/dnd/br-2024/spell-descriptions
 * These are selected loadouts, never grants inferred from an archetype.
 */
import type {Session} from './session.ts';
import type {Ability,ClassId} from './classes.ts';
import {PILOT_CLASS_SPELL_CHOICES} from './class-actions.ts';
import {modifier} from '../packages/rules-engine/index.ts';
import type {DamageDefense,DamageType} from '../packages/rules-engine/damage.ts';
import {PARTY_SPELLS,selectedPartySpells,type PartyMagicSession} from './party-spells.ts';
export {PARTY_SPELLS,type PartySpell} from './party-spells.ts';
import {characterEquipment,CHARACTER_WEAPONS} from './character-equipment.ts';
export type PartyWeapon={name:string;count:number;sides:number;flat:number;bonus:number;range:number;longRange:number;type:DamageType;ranged:boolean;meleeOrRanged?:boolean};
export type PartyProfile=DamageDefense&{protectiveMagic?:{remaining:number;maximum:3;recharge:'long';source:string};name:string;ac:number;level:number;conSave:number;saves:Record<Ability,number>;weapon:PartyWeapon;dagger:PartyWeapon;spells:Record<string,{classId:ClassId;ability:Ability;bonus:number;dc:number}>;standardSlots:number[];pact:{level:number;remaining:number};resistances:DamageType[];creatureType?:string;savingThrowAdvantages?:string[];evasion?:boolean};
export function partyHeroProfile(g:Session):PartyProfile{
 const s=g.pilot?.sheet;
 if(!s)throw new RangeError('Party combat requires a persisted class character sheet');
 const c=s.classId,mod=(a:Ability)=>modifier(s.abilities[a]),pb=s.proficiencyBonus;
 const equipment=characterEquipment(s),w=equipment.weapon?CHARACTER_WEAPONS[equipment.weapon]:null;
 const monk=s.classes.some(v=>v.classId==='monk')&&equipment.armor===null&&!equipment.shield;
 const ability=w?(w.finesse||monk&&(!w.ranged&&w.grip!=='two')?Math.max(mod('str'),mod('dex')):mod(w.ability)):monk?Math.max(mod('str'),mod('dex')):mod('str');
 const weapon:PartyWeapon=w?{...w,sides:equipment.hands===2&&w.versatileSides?w.versatileSides:w.sides,flat:ability,bonus:ability+pb-2*s.exhaustion}:{name:'Unarmed Strike',count:0,sides:4,flat:1+ability,bonus:ability+pb-2*s.exhaustion,range:5,longRange:5,type:'bludgeoning',ranged:false};
 // The old encounter does not establish a spare dagger in inventory. Only a
 // possessed dagger or spear can be thrown; no class-to-item grant is inferred.
 const throwable=equipment.weapon==='dagger'||equipment.weapon==='spear';
 const dagger:PartyWeapon=throwable?{...weapon,name:weapon.name+' (thrown)',range:20,longRange:60,ranged:true,sides:w!.sides}: {...weapon,range:0,longRange:0};
 const spells:PartyProfile['spells']={};
 for(const casting of s.spellcasting){
  const defaults=PILOT_CLASS_SPELL_CHOICES[casting.classId]??[];
  const legacy=g.classCombat?.loadout[casting.classId];
  // Exact historical default signatures are not explicit preparation choices.
  // Shield was added to the solo defaults after existing characters were saved.
  const previousDefaults=['wizard','sorcerer'].includes(casting.classId)?defaults.filter(id=>id!=='shield'):defaults;
  const matches=(choices:string[])=>legacy&&legacy.length===choices.length&&legacy.every(id=>choices.includes(id));
  const unchanged=matches(defaults)||matches(previousDefaults);
  const explicit=(g as PartyMagicSession).partySpellLoadout?.[casting.classId]??(legacy&&!unchanged?legacy:undefined);
  const ids=selectedPartySpells(s,casting.classId,casting.maxSpellLevel,explicit);
  for(const id of ids)spells[id]={classId:casting.classId,ability:casting.ability,bonus:casting.attackBonus-2*s.exhaustion,dc:casting.saveDC};
  if(casting.classId==='paladin'&&s.classes.some(c=>c.classId==='paladin'&&c.level>=2))spells['divine-smite']={classId:'paladin',ability:casting.ability,bonus:casting.attackBonus-2*s.exhaustion,dc:casting.saveDC};
 }
 const saves=Object.fromEntries((['str','dex','con','int','wis','cha'] as Ability[]).map(a=>[a,mod(a)+(s.savingThrows.includes(a)?pb:0)-2*s.exhaustion])) as Record<Ability,number>;
 return {name:g.config.heroName,ac:g.hero.ac,level:s.totalLevel,conSave:saves.con,saves,weapon,dagger,spells,standardSlots:[...s.slots.standard],pact:{level:s.slots.pact.level,remaining:s.slots.pact.remaining},resistances:[...s.originMechanics.resistances],creatureType:'Humanoid',savingThrowAdvantages:[...s.originMechanics.savingThrowAdvantages],evasion:s.classes.some(c=>(c.classId==='rogue'||c.classId==='monk')&&c.level>=7)};
}

/** The die is a creature-owned one-hour benefit; it can outlive its grantor's turn. */
export type PartyBardicInspiration={sourceId:string;sides:number;expiresAtMinute:number};
export type InspiredSession=Session&{partyBardicInspiration?:PartyBardicInspiration};

/** Deflect uses the source Monk class level and ability modifier, never a save
 * bonus, proficiency/exhaustion modifier, character level or archetype. */
export function partyMonkDeflect(g:Session|undefined):{monkLevel:number;dexterityModifier:number;redirectDC:number;martialArtsDie:number}|undefined{
 const sheet=g?.pilot?.sheet,monkLevel=sheet?.classes.find(c=>c.classId==='monk')?.level??0;
 if(!sheet||monkLevel<3)return;
 return {monkLevel,dexterityModifier:modifier(sheet.abilities.dex),redirectDC:8+sheet.proficiencyBonus+modifier(sheet.abilities.wis),martialArtsDie:sheet.mechanics.martialArtsDie};
}
