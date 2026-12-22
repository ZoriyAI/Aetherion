/** Explicit PHB 2024 encounter equipment and prepared spell selections.
 * Authority: https://www.dndbeyond.com/sources/dnd/br-2024/character-classes
 * https://www.dndbeyond.com/sources/dnd/br-2024/spell-descriptions
 * These are selected loadouts, never grants inferred from an archetype.
 */
import type {Session} from './session.ts';
import type {Ability,ClassId} from './classes.ts';
import {PILOT_CLASS_SPELL_CHOICES} from './class-actions.ts';
import {modifier} from '../packages/rules-engine/index.ts';
import type {DamageType} from '../packages/rules-engine/damage.ts';
export type PartySpell={id:string;ru:string;en:string;level:number;range:number;cost:'action'|'bonusAction'|'reaction';kind:'attack'|'auto'|'save'|'heal'|'shield'|'counterspell';dice:number;sides:number;type:DamageType;ability?:Ability;half?:boolean;upcast?:number;components:('V'|'S'|'M')[]};
export const PARTY_SPELLS:Record<string,PartySpell>={
 'shield':{id:'shield',ru:'Щит',en:'Shield',level:1,range:0,cost:'reaction',kind:'shield',dice:0,sides:4,type:'force',components:['V','S']},
 'counterspell':{id:'counterspell',ru:'Контрзаклинание',en:'Counterspell',level:3,range:60,cost:'reaction',kind:'counterspell',dice:0,sides:4,type:'force',components:['S']},
 'fire-bolt':{id:'fire-bolt',ru:'Огненный снаряд',en:'Fire Bolt',level:0,range:120,cost:'action',kind:'attack',dice:1,sides:10,type:'fire',components:['V','S']},
 'ray-of-frost':{id:'ray-of-frost',ru:'Луч холода',en:'Ray of Frost',level:0,range:60,cost:'action',kind:'attack',dice:1,sides:8,type:'cold',components:['V','S']},
 'eldritch-blast':{id:'eldritch-blast',ru:'Потусторонний разряд',en:'Eldritch Blast',level:0,range:120,cost:'action',kind:'attack',dice:1,sides:10,type:'force',components:['V','S']},
 'sacred-flame':{id:'sacred-flame',ru:'Священное пламя',en:'Sacred Flame',level:0,range:60,cost:'action',kind:'save',ability:'dex',dice:1,sides:8,type:'radiant',components:['V','S']},
 'vicious-mockery':{id:'vicious-mockery',ru:'Злая насмешка',en:'Vicious Mockery',level:0,range:60,cost:'action',kind:'save',ability:'wis',dice:1,sides:6,type:'psychic',components:['V']},
 'magic-missile':{id:'magic-missile',ru:'Волшебная стрела',en:'Magic Missile',level:1,range:120,cost:'action',kind:'auto',dice:3,sides:4,type:'force',upcast:1,components:['V','S']},
 'guiding-bolt':{id:'guiding-bolt',ru:'Направляющий снаряд',en:'Guiding Bolt',level:1,range:120,cost:'action',kind:'attack',dice:4,sides:6,type:'radiant',upcast:1,components:['V','S']},
 'healing-word':{id:'healing-word',ru:'Лечащее слово',en:'Healing Word',level:1,range:60,cost:'bonusAction',kind:'heal',dice:2,sides:4,type:'radiant',upcast:2,components:['V']},
 'cure-wounds':{id:'cure-wounds',ru:'Лечение ран',en:'Cure Wounds',level:1,range:5,cost:'action',kind:'heal',dice:2,sides:8,type:'radiant',upcast:2,components:['V','S']},
};
export type PartyWeapon={name:string;count:number;sides:number;flat:number;bonus:number;range:number;longRange:number;type:DamageType;ranged:boolean};
export type PartyProfile={name:string;ac:number;level:number;conSave:number;saves:Record<Ability,number>;weapon:PartyWeapon;dagger:PartyWeapon;spells:Record<string,{classId:ClassId;ability:Ability;bonus:number;dc:number}>;standardSlots:number[];pact:{level:number;remaining:number};resistances:DamageType[]};
export function partyHeroProfile(g:Session):PartyProfile{
 const s=g.pilot?.sheet;
 if(!s)throw new RangeError('Party combat requires a persisted class character sheet');
 const c=s.classId,mod=(a:Ability)=>modifier(s.abilities[a]),pb=s.proficiencyBonus;
 const equipment:Record<ClassId,{name:string;count:number;sides:number;ability:Ability;range:number;longRange:number;type:DamageType;ranged:boolean}>={
  barbarian:{name:'Greataxe',count:1,sides:12,ability:'str',range:5,longRange:5,type:'slashing',ranged:false},
  fighter:{name:'Greatsword',count:2,sides:6,ability:'str',range:5,longRange:5,type:'slashing',ranged:false},
  paladin:{name:'Longsword',count:1,sides:8,ability:'str',range:5,longRange:5,type:'slashing',ranged:false},
  ranger:{name:'Longbow',count:1,sides:8,ability:'dex',range:150,longRange:600,type:'piercing',ranged:true},
  rogue:{name:'Rapier',count:1,sides:8,ability:'dex',range:5,longRange:5,type:'piercing',ranged:false},
  monk:{name:'Quarterstaff (two hands)',count:1,sides:8,ability:'dex',range:5,longRange:5,type:'bludgeoning',ranged:false},
  bard:{name:'Dagger',count:1,sides:4,ability:'dex',range:5,longRange:5,type:'piercing',ranged:false},
  cleric:{name:'Mace',count:1,sides:6,ability:'str',range:5,longRange:5,type:'bludgeoning',ranged:false},
  druid:{name:'Quarterstaff',count:1,sides:6,ability:'str',range:5,longRange:5,type:'bludgeoning',ranged:false},
  sorcerer:{name:'Dagger',count:1,sides:4,ability:'dex',range:5,longRange:5,type:'piercing',ranged:false},
  warlock:{name:'Dagger',count:1,sides:4,ability:'dex',range:5,longRange:5,type:'piercing',ranged:false},
  wizard:{name:'Dagger',count:1,sides:4,ability:'dex',range:5,longRange:5,type:'piercing',ranged:false},
 };
 const w=equipment[c],weapon={...w,flat:mod(w.ability),bonus:mod(w.ability)+pb-2*s.exhaustion};
 const dagger={name:'Thrown dagger',count:1,sides:4,flat:Math.max(mod('dex'),mod('str')),bonus:Math.max(mod('dex'),mod('str'))+pb-2*s.exhaustion,range:20,longRange:60,type:'piercing' as const,ranged:true};
 const spells:PartyProfile['spells']={};
 for(const casting of s.spellcasting){
  const defaults=PILOT_CLASS_SPELL_CHOICES[casting.classId]??[];
  const selected=g.classCombat?.loadout[casting.classId];
  const isDefault=!selected||selected.length===defaults.length&&selected.every(id=>defaults.includes(id));
  const ids=[...(selected??defaults)];
  // This party encounter makes its legal prepared selections explicit on the sheet view.
  if(isDefault&&['wizard','sorcerer'].includes(casting.classId))ids.push('shield');
  if(isDefault&&['wizard','sorcerer','warlock'].includes(casting.classId)&&casting.maxSpellLevel>=3)ids.push('counterspell');
  for(const id of ids){const spell=PARTY_SPELLS[id];if(spell&&spell.level<=casting.maxSpellLevel)spells[id]={classId:casting.classId,ability:casting.ability,bonus:casting.attackBonus-2*s.exhaustion,dc:casting.saveDC};}
 }
 const saves=Object.fromEntries((['str','dex','con','int','wis','cha'] as Ability[]).map(a=>[a,mod(a)+(s.savingThrows.includes(a)?pb:0)-2*s.exhaustion])) as Record<Ability,number>;
 return {name:g.config.heroName,ac:g.hero.ac,level:s.totalLevel,conSave:saves.con,saves,weapon,dagger,spells,standardSlots:[...s.slots.standard],pact:{level:s.slots.pact.level,remaining:s.slots.pact.remaining},resistances:[...s.originMechanics.resistances]};
}

/** The die is a creature-owned one-hour benefit; it can outlive its grantor's turn. */
export type PartyBardicInspiration={sourceId:string;sides:number;expiresAtMinute:number};
export type InspiredSession=Session&{partyBardicInspiration?:PartyBardicInspiration};
