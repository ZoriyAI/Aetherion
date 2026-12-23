/** Official 2024 spell data and legal encounter selections.
 * https://www.dndbeyond.com/sources/dnd/br-2024/spell-descriptions
 * https://www.dndbeyond.com/sources/dnd/br-2024/character-classes
 */
import type {Ability,ClassCharacter,ClassId} from './classes.ts';
import {catalogMechanicsRecord,nativeFields,assertSrdOverlap} from './srd-mechanics.ts';
import type {DamageType} from '../packages/rules-engine/damage.ts';
import type {Session} from './session.ts';
import {characterMaterial,characterEquipment} from './character-equipment.ts';
import {areaContainsPoint,type SpellArea} from '../packages/rules-engine/spells.ts';
export type PartyArea={shape:'sphere'|'cone'|'cube'|'line'|'emanation';size:number};
export type PartySpell={id:string;ru:string;en:string;level:number;range:number;cost:'action'|'bonusAction'|'reaction';kind:'attack'|'auto'|'save'|'heal'|'shield'|'counterspell'|'buff'|'control'|'aura'|'smite';dice:number;sides:number;type:DamageType;ability?:Ability;half?:boolean;upcast?:number;components:('V'|'S'|'M')[];classes:ClassId[];area?:PartyArea;targets?:number;targetUpcast?:boolean;concentration?:number;duration?:number;condition?:'Paralyzed'|'Blinded'|'Deafened';sight?:boolean;melee?:boolean;ritual?:boolean};
function catalogSpell(value:PartySpell):PartySpell {
 const native=nativeFields('spell',value.id)??(value.id==='blindness-deafness'?nativeFields('spell','blindnessdeafness'):undefined);
 // Legacy and non-admitted catalog records may be read for reference only.
 if(!native)return value;
 assertSrdOverlap(value.id,'level',native.level,value.level);
 assertSrdOverlap(value.id,'components',[...native.components].sort(),[...value.components].sort());
 assertSrdOverlap(value.id,'classes',[...native.classes].sort(),[...value.classes].sort());
 assertSrdOverlap(value.id,'ritual',native.ritual,!!value.ritual);
 assertSrdOverlap(value.id,'concentration',native.concentrationRequired,!!value.concentration);
 assertSrdOverlap(value.id,'range',native.range,value.range);
 if(value.concentration!==undefined||value.duration!==undefined)
  assertSrdOverlap(value.id,'durationMinutes',native.duration,value.concentration??value.duration);
 if(native.combatCastable)assertSrdOverlap(value.id,'castingTime',native.cost,value.cost);
 else if(!('minutes' in value))throw new RangeError('Long spell cannot be cast in combat: '+value.id);
 else assertSrdOverlap(value.id,'castingMinutes',native.castingTimeMinutes,value.minutes);
 return {...value,level:native.level!,components:[...native.components],classes:[...native.classes] as ClassId[],
  range:native.range!,cost:native.cost??value.cost,ritual:native.ritual!};
}
const arcane:ClassId[]=['sorcerer','wizard'],healers:ClassId[]=['bard','cleric','druid'];
const spell=(id:string,ru:string,en:string,level:number,range:number,cost:PartySpell['cost'],kind:PartySpell['kind'],dice:number,sides:number,type:DamageType,classes:ClassId[],extra:Partial<PartySpell>={}):PartySpell=>({id,ru,en,level,range,cost,kind,dice,sides,type,classes,components:['V','S'],...extra});
export const PARTY_SPELLS:Record<string,PartySpell>=catalogMechanicsRecord(Object.fromEntries([
 spell('shield','Щит','Shield',1,0,'reaction','shield',0,4,'force',arcane),
 spell('counterspell','Контрзаклинание','Counterspell',3,60,'reaction','counterspell',0,4,'force',[...arcane,'warlock'],{components:['S'],sight:true}),
 spell('divine-smite','Божественная кара','Divine Smite',1,0,'bonusAction','smite',2,8,'radiant',['paladin'],{upcast:1,components:['V']}),
 spell('fire-bolt','Огненный снаряд','Fire Bolt',0,120,'action','attack',1,10,'fire',arcane),
 spell('ray-of-frost','Луч холода','Ray of Frost',0,60,'action','attack',1,8,'cold',arcane),
 spell('eldritch-blast','Потусторонний разряд','Eldritch Blast',0,120,'action','attack',1,10,'force',['warlock']),
 spell('sacred-flame','Священное пламя','Sacred Flame',0,60,'action','save',1,8,'radiant',['cleric'],{ability:'dex',sight:true}),
 spell('vicious-mockery','Злая насмешка','Vicious Mockery',0,60,'action','save',1,6,'psychic',['bard'],{ability:'wis',components:['V'],sight:true}),
 spell('magic-missile','Волшебная стрела','Magic Missile',1,120,'action','auto',3,4,'force',arcane,{upcast:1,sight:true}),
 spell('guiding-bolt','Направляющий снаряд','Guiding Bolt',1,120,'action','attack',4,6,'radiant',['cleric'],{upcast:1}),
 spell('healing-word','Лечащее слово','Healing Word',1,60,'bonusAction','heal',2,4,'radiant',healers,{upcast:2,components:['V'],sight:true}),
 spell('cure-wounds','Лечение ран','Cure Wounds',1,5,'action','heal',2,8,'radiant',[...healers,'paladin','ranger'],{upcast:2}),
 spell('acid-splash','Кислотные брызги','Acid Splash',0,60,'action','save',1,6,'acid',arcane,{ability:'dex',area:{shape:'sphere',size:5}}),
 spell('poison-spray','Ядовитые брызги','Poison Spray',0,30,'action','attack',1,12,'poison',[...arcane,'druid','warlock']),
 spell('chill-touch','Леденящее прикосновение','Chill Touch',0,5,'action','attack',1,10,'necrotic',[...arcane,'warlock'],{melee:true}),
 spell('inflict-wounds','Нанесение ран','Inflict Wounds',1,5,'action','save',2,10,'necrotic',['cleric'],{ability:'con',half:true,upcast:1}),
 spell('ray-of-sickness','Луч болезни','Ray of Sickness',1,60,'action','attack',2,8,'poison',arcane,{upcast:1}),
 spell('burning-hands','Огненные ладони','Burning Hands',1,0,'action','save',3,6,'fire',arcane,{ability:'dex',half:true,upcast:1,area:{shape:'cone',size:15}}),
 spell('thunderwave','Волна грома','Thunderwave',1,0,'action','save',2,8,'thunder',[...arcane,'bard','druid'],{ability:'con',half:true,upcast:1,area:{shape:'cube',size:15}}),
 spell('shatter','Дребезги','Shatter',2,60,'action','save',3,8,'thunder',[...arcane,'bard'],{ability:'con',half:true,upcast:1,components:['V','S','M'],area:{shape:'sphere',size:10}}),
 spell('fireball','Огненный шар','Fireball',3,150,'action','save',8,6,'fire',arcane,{ability:'dex',half:true,upcast:1,components:['V','S','M'],area:{shape:'sphere',size:20}}),
 spell('lightning-bolt','Молния','Lightning Bolt',3,0,'action','save',8,6,'lightning',arcane,{ability:'dex',half:true,upcast:1,components:['V','S','M'],area:{shape:'line',size:100}}),
 spell('mass-healing-word','Множественное лечащее слово','Mass Healing Word',3,60,'bonusAction','heal',2,4,'radiant',['bard','cleric'],{upcast:1,targets:6,components:['V'],sight:true}),
 spell('bless','Благословение','Bless',1,30,'action','buff',0,4,'radiant',['cleric','paladin'],{targets:3,targetUpcast:true,concentration:1,components:['V','S','M']}),
 spell('bane','Порча','Bane',1,30,'action','control',0,4,'necrotic',['bard','cleric','warlock'],{ability:'cha',targets:3,targetUpcast:true,concentration:1,components:['V','S','M'],sight:true}),
 spell('hold-person','Удержание личности','Hold Person',2,60,'action','control',0,4,'psychic',[...arcane,...healers,'warlock'],{ability:'wis',targets:1,targetUpcast:true,concentration:1,condition:'Paralyzed',components:['V','S','M'],sight:true}),
 spell('hold-monster','Удержание чудовища','Hold Monster',5,90,'action','control',0,4,'psychic',[...arcane,'bard','warlock'],{ability:'wis',targets:1,targetUpcast:true,concentration:1,condition:'Paralyzed',components:['V','S','M'],sight:true}),
 spell('shield-of-faith','Щит веры','Shield of Faith',1,60,'bonusAction','buff',0,4,'radiant',['cleric','paladin'],{concentration:10,components:['V','S','M']}),
 spell('spirit-guardians','Духовные стражи','Spirit Guardians',3,0,'action','aura',3,8,'radiant',['cleric'],{ability:'wis',half:true,upcast:1,concentration:10,components:['V','S','M']}),
 spell('blindness-deafness','Слепота/глухота','Blindness/Deafness',2,120,'action','control',0,4,'necrotic',[...arcane,'bard','cleric'],{ability:'con',targets:1,targetUpcast:true,duration:1,condition:'Blinded',components:['V'],sight:true}),
].map(s=>[s.id,s])),(_id,value)=>catalogSpell(value));
/** Full class table caps, with no subclass or feat spell grants inferred. */
const fullPrepared=[4,5,6,7,9,10,11,12,14,15,16,16,17,17,18,18,19,20,21,22];
const wizardPrepared=[4,5,6,7,9,10,11,12,14,15,16,16,17,18,19,21,22,23,24,25];
const sorcererPrepared=[2,4,...fullPrepared.slice(2)];
const warlockPrepared=[2,3,4,5,6,7,8,9,10,10,11,11,12,12,13,13,14,14,15,15];
const halfPrepared=[2,3,4,5,6,6,7,7,9,9,10,10,11,11,12,12,14,14,15,15];
export type PartyMagicSession=Session&{partySpellLoadout?:Partial<Record<ClassId,string[]>>;partySpellAlignment?:'good'|'neutral'|'evil'};
/** Shared solo/table authority. Casting time is distinct from effect duration. */
export const RITUAL_EXTRA_MINUTES=10;
export type RitualId='detect-magic'|'identify'|'comprehend-languages';
export type RitualSpell=PartySpell&{ritual:true;minutes:number;duration:number};
export const RITUAL_SPELLS:Record<RitualId,RitualSpell>=catalogMechanicsRecord({
 'detect-magic':{...spell('detect-magic','Обнаружение магии','Detect Magic',1,0,'action','buff',0,4,'force',[...arcane,...healers,'paladin','ranger','warlock'],{concentration:10}),ritual:true,minutes:0.1,duration:10},
 identify:{...spell('identify','Опознание','Identify',1,5,'action','buff',0,4,'force',['bard','wizard'],{components:['V','S','M']}),ritual:true,minutes:1,duration:0},
 'comprehend-languages':{...spell('comprehend-languages','Понимание языков','Comprehend Languages',1,0,'action','buff',0,4,'force',[...arcane,'bard','warlock'],{components:['V','S','M']}),ritual:true,minutes:0.1,duration:60},
} as Record<RitualId,RitualSpell>,(_id,value)=>catalogSpell(value) as RitualSpell);
export function canCastAsRitual(spellId:string,inCombat:boolean):boolean{return !inCombat&&(PARTY_SPELLS[spellId]?.ritual??RITUAL_SPELLS[spellId as RitualId]?.ritual)===true;}
export function partySpellCaps(classId:ClassId,level:number){
 const index=level-1;
 if(['paladin','ranger'].includes(classId))return {cantrips:0,prepared:halfPrepared[index]};
 if(['fighter','rogue'].includes(classId))return {cantrips:level>=10?3:2,prepared:[0,0,3,4,4,4,5,6,6,7,8,8,9,10,10,11,11,11,12,13][index]};
 const base=classId==='sorcerer'?4:classId==='wizard'||classId==='cleric'?3:2;
 return {cantrips:base+(level>=4?1:0)+(level>=10?1:0),prepared:(classId==='warlock'?warlockPrepared:classId==='wizard'?wizardPrepared:classId==='sorcerer'?sorcererPrepared:fullPrepared)[index]};
}
const selections:Partial<Record<ClassId,string[]>>={
 bard:['vicious-mockery','healing-word','cure-wounds','bane','thunderwave','hold-person','shatter','blindness-deafness','mass-healing-word','hold-monster'],
 cleric:['sacred-flame','spirit-guardians','guiding-bolt','healing-word','cure-wounds','bless','bane','shield-of-faith','inflict-wounds','hold-person','blindness-deafness','mass-healing-word'],
 druid:['poison-spray','healing-word','cure-wounds','thunderwave','hold-person'],paladin:['cure-wounds','bless','shield-of-faith'],ranger:['cure-wounds'],
 sorcerer:['fire-bolt','ray-of-frost','acid-splash','poison-spray','magic-missile','shield','counterspell','fireball','lightning-bolt','burning-hands','thunderwave','hold-person','shatter','ray-of-sickness','blindness-deafness','hold-monster'],
 warlock:['eldritch-blast','chill-touch','bane','hold-person','counterspell','hold-monster'],
 wizard:['fire-bolt','ray-of-frost','acid-splash','chill-touch','magic-missile','shield','counterspell','fireball','lightning-bolt','burning-hands','thunderwave','hold-person','shatter','ray-of-sickness','blindness-deafness','hold-monster'],
};
export function selectedPartySpells(sheet:ClassCharacter,classId:ClassId,maxLevel:number,explicit?:string[]):string[]{
 const level=sheet.classes.find(c=>c.classId===classId)!.level,caps=partySpellCaps(classId,level),listClass=['fighter','rogue'].includes(classId)?'wizard':classId;
 const chosen=explicit??selections[classId]??[],result:string[]=[];let cantrips=0,prepared=0;
 const seen=new Set<string>();
 for(const id of chosen){const s=PARTY_SPELLS[id]??RITUAL_SPELLS[id as RitualId];
  if(!s||!s.classes.includes(listClass as ClassId)||s.level>maxLevel){if(explicit)throw new RangeError(`Illegal or unsupported prepared spell: ${classId}/${id}`);continue;}
  if(seen.has(id))throw new RangeError('Duplicate prepared spell');seen.add(id);
  if(s.level===0){if(cantrips>=caps.cantrips){if(explicit)throw new RangeError('Cantrip selection exceeds class level');continue;}cantrips++;}
  else if(!(classId==='paladin'&&level>=2&&id==='divine-smite')){if(prepared>=caps.prepared){if(explicit)throw new RangeError('Prepared spell selection exceeds class level');continue;}prepared++;}
  // Utility rituals count against preparation but are resolved by the campaign
  // casting lifecycle, never as instantaneous combat buffs.
  if(PARTY_SPELLS[id])result.push(id);
 }
 return result;
}
/** Material ownership is explicit inventory truth, never inferred from knowing a spell. */
export function hasPartySpellMaterials(g:Session,spell:Pick<PartySpell,'id'|'components'>,classId:ClassId):boolean{
 if(!spell.components.includes('M'))return true;
 const material=characterMaterial(g.pilot!.sheet);if(!material)return false;
 if(spell.id==='bless')return material.kind==='holy-symbol'&&material.valueGp>=5;
 if(material.kind==='component-pouch')return true;
 const focus=['cleric','paladin'].includes(classId)?'holy-symbol':['druid','ranger'].includes(classId)?'druidic-focus':classId==='bard'?'musical-instrument':['sorcerer','warlock','wizard'].includes(classId)?'arcane-focus':null;
 return material.kind===focus;

}
export function freeSpellHands(g:Session,weaponStowed=false,occupiedHands=0):number{
 const equipment=characterEquipment(g.pilot!.sheet),weaponHeld=equipment.weapon!==null&&!weaponStowed;
 // A two-handed weapon can be held in one hand while its other hand gestures.
 const material=equipment.material;
 const sharedWeapon=material?.form==='quarterstaff'&&equipment.weapon==='quarterstaff'&&weaponHeld;
 const heldMaterial=material?.access==='held'&&!sharedWeapon;
 return 2-Number(equipment.shield)-Number(weaponHeld)-Number(Boolean(equipment.offhand))-Number(heldMaterial)-Number(Boolean(equipment.heldItem))-occupiedHands;
}
export function spellComponentsInHand(g:Session,spell:Pick<PartySpell,'id'|'components'>,classId:ClassId,weaponStowed=false,occupiedHands=0):boolean{
 if(!hasPartySpellMaterials(g,spell,classId))return false;
 if(!spell.components.includes('S')&&!spell.components.includes('M'))return true;
 const equipment=characterEquipment(g.pilot!.sheet),material=equipment.material;
 const freeHands=freeSpellHands(g,weaponStowed,occupiedHands);
 if(freeHands<0)return false;
 if(spell.components.includes('M')){
  // Held focus and its somatic component share one hand. A worn symbol or
  // pouch still needs a free hand for the accompanying somatic gesture.
  if(material?.access==='held'&&material.kind!=='component-pouch')return true;
  if(material?.kind==='holy-symbol'&&material.access==='worn')return !spell.components.includes('S')||freeHands>0;
  return material?.kind==='component-pouch'&&freeHands>0;
 }
 return !spell.components.includes('S')||freeHands>0;
}

/** Exact area intersection for the encounter's existing collinear point positions.
 * Self cone/cube/line exclude their origin; spheres include their center and caster.
 */
export function partyAreaContains(area:PartyArea,origin:number,centerOrDirection:number,position:number):boolean{
 const point={x:position,y:0,z:0},start={x:origin,y:0,z:0},direction={x:Math.sign(centerOrDirection),y:0,z:0},up={x:0,y:0,z:1};
 let template:SpellArea;
 if(area.shape==='emanation')template={shape:'Emanation',originBounds:{min:start,max:start},radius:area.size,includeOrigin:false};
 else if(area.shape==='sphere')template={shape:'Sphere',origin:{x:centerOrDirection,y:0,z:0},radius:area.size};
 else if(area.shape==='cone')template={shape:'Cone',origin:start,direction,length:area.size,includeOrigin:false};
 else if(area.shape==='cube')template={shape:'Cube',origin:start,direction,up,size:area.size,originFaceOffset:{right:area.size/2,up:area.size/2},includeOrigin:false};
 else template={shape:'Line',origin:start,direction,up,length:area.size,width:5,height:5,includeOrigin:false};
 return areaContainsPoint(template,point);
}
