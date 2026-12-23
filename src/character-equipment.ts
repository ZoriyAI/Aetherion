import type {Ability, ClassCharacter, ClassId} from './classes.ts';
import type {DamageType} from '../packages/rules-engine/damage.ts';
import {modifier,type WeaponMastery} from '../packages/rules-engine/index.ts';
import {catalogMechanicsRecord,srdArmor,nativeFields,assertSrdOverlap} from './srd-mechanics.ts';

/** PHB 2024 equipment table; training never grants possession of an item. */
const AUTHORED_ARMOR = {
 padded:{training:'light',base:11,dexCap:null},leather:{training:'light',base:11,dexCap:null},
 'studded-leather':{training:'light',base:12,dexCap:null},hide:{training:'medium',base:12,dexCap:2},
 'chain-shirt':{training:'medium',base:13,dexCap:2},'scale-mail':{training:'medium',base:14,dexCap:2},
 breastplate:{training:'medium',base:14,dexCap:2},'half-plate':{training:'medium',base:15,dexCap:2},
 'ring-mail':{training:'heavy',base:14,dexCap:0},'chain-mail':{training:'heavy',base:16,dexCap:0},
 splint:{training:'heavy',base:17,dexCap:0},plate:{training:'heavy',base:18,dexCap:0},
} as const;
export type ArmorId=keyof typeof AUTHORED_ARMOR;
const armorSlug=(id:string)=>['leather','studded-leather','padded','hide','half-plate','splint','plate'].includes(id)?id+'-armor':id;
export const CHARACTER_ARMOR=catalogMechanicsRecord(AUTHORED_ARMOR,(id,value)=>{
 const resolved=nativeFields('armor',armorSlug(id))?.armor;
 if(!resolved)return value;
 for(const field of ['training','base','dexCap'] as const)assertSrdOverlap(id,field,resolved[field],value[field]);
 return resolved as typeof value;
});
/** Catalog don/doff data; missing records stay unknown. */
export function equipmentArmorTiming(id:ArmorId|'shield'):{donTime:string|null;doffTime:string|null}|null {
 const entry=srdArmor(armorSlug(id));return entry?{donTime:entry.donTime,doffTime:entry.doffTime}:null;
}
type WeaponDefinition={name:string;count:number;sides:number;ability:Ability;range:number;longRange:number;type:DamageType;ranged:boolean;grip:'one'|'two'|'versatile';versatileSides?:number;finesse?:boolean;mastery:WeaponMastery;category:'simple'|'martial';light?:boolean};
export type WeaponId='greataxe'|'greatsword'|'longsword'|'longbow'|'shortbow'|'rapier'|'shortsword'|'quarterstaff'|'spear'|'dagger'|'mace'|'sickle'|'greatclub';
const AUTHORED_WEAPONS:Record<WeaponId,WeaponDefinition>={
 greataxe:{name:'Greataxe',count:1,sides:12,ability:'str',range:5,longRange:5,type:'slashing',ranged:false,grip:'two',mastery:'cleave',category:'martial'},
 greatsword:{name:'Greatsword',count:2,sides:6,ability:'str',range:5,longRange:5,type:'slashing',ranged:false,grip:'two',mastery:'graze',category:'martial'},
 longsword:{name:'Longsword',count:1,sides:8,ability:'str',range:5,longRange:5,type:'slashing',ranged:false,grip:'versatile',versatileSides:10,mastery:'sap',category:'martial'},
 longbow:{name:'Longbow',count:1,sides:8,ability:'dex',range:150,longRange:600,type:'piercing',ranged:true,grip:'two',mastery:'slow',category:'martial'},
 shortbow:{name:'Shortbow',count:1,sides:6,ability:'dex',range:80,longRange:320,type:'piercing',ranged:true,grip:'two',mastery:'vex',category:'simple'},
 rapier:{name:'Rapier',count:1,sides:8,ability:'dex',range:5,longRange:5,type:'piercing',ranged:false,grip:'one',finesse:true,mastery:'vex',category:'martial'},
 shortsword:{name:'Shortsword',count:1,sides:6,ability:'dex',range:5,longRange:5,type:'piercing',ranged:false,grip:'one',finesse:true,mastery:'vex',category:'martial',light:true},
 quarterstaff:{name:'Quarterstaff',count:1,sides:6,ability:'str',range:5,longRange:5,type:'bludgeoning',ranged:false,grip:'versatile',versatileSides:8,mastery:'topple',category:'simple'},
 spear:{name:'Spear',count:1,sides:6,ability:'str',range:5,longRange:5,type:'piercing',ranged:false,grip:'versatile',versatileSides:8,mastery:'sap',category:'simple'},
 dagger:{name:'Dagger',count:1,sides:4,ability:'dex',range:5,longRange:5,type:'piercing',ranged:false,grip:'one',finesse:true,mastery:'nick',category:'simple',light:true},
 mace:{name:'Mace',count:1,sides:6,ability:'str',range:5,longRange:5,type:'bludgeoning',ranged:false,grip:'one',mastery:'sap',category:'simple'},
 sickle:{name:'Sickle',count:1,sides:4,ability:'str',range:5,longRange:5,type:'slashing',ranged:false,grip:'one',mastery:'nick',category:'simple',light:true},
 greatclub:{name:'Greatclub',count:1,sides:8,ability:'str',range:5,longRange:5,type:'bludgeoning',ranged:false,grip:'two',mastery:'push',category:'simple'},
};
export const CHARACTER_WEAPONS=catalogMechanicsRecord(AUTHORED_WEAPONS,(id,value)=>{
 const resolved=nativeFields('weapon',id)?.weapon;
 if(!resolved)return value;
 if(resolved.count===0||resolved.sides===null||resolved.fixedDamage!==undefined)throw new RangeError(`Fixed damage cannot replace authored dice-based weapon: ${id}`);
 for(const field of ['name','count','sides','type','mastery','category','ranged','ability','grip','range','longRange'] as const)assertSrdOverlap(id,field,resolved[field],value[field]);
 assertSrdOverlap(id,'finesse',!!resolved.finesse,!!value.finesse);
 assertSrdOverlap(id,'light',!!resolved.light,!!value.light);
 assertSrdOverlap(id,'versatileSides',resolved.versatileSides??null,value.versatileSides??null);
 return {...resolved,sides:resolved.sides};
});
export type MaterialEquipment={kind:'arcane-focus'|'druidic-focus'|'holy-symbol'|'musical-instrument'|'component-pouch';form:'crystal'|'orb'|'quarterstaff'|'amulet'|'mistletoe'|'lute'|'pouch';access:'held'|'worn'|'carried';valueGp:number};
export const HANDHELD_SUPPLIES=['potion','torch','tinderbox','oil','thieves-tools','pearl'] as const;
export type HeldSupplyId=typeof HANDHELD_SUPPLIES[number];
export type HeldSupply={id:HeldSupplyId;hand:'right'|'left'};
export type CharacterEquipment={heldItem?:HeldSupply|null;armor:ArmorId|null;shield:boolean;weapon:WeaponId|null;hands:1|2;offhand?:'dagger'|'sickle'|'shortsword'|null;material?:MaterialEquipment|null};
const materialCosts:Record<MaterialEquipment['kind'],Partial<Record<MaterialEquipment['form'],number>>>={
 'arcane-focus':{crystal:10,orb:20,quarterstaff:5},'druidic-focus':{quarterstaff:5,mistletoe:1},
 'holy-symbol':{amulet:5},'musical-instrument':{lute:35},'component-pouch':{pouch:25},
};
export function characterMaterial(sheet:Pick<ClassCharacter,'equipment'>):MaterialEquipment|null {
 return structuredClone(sheet.equipment?.material??null);
}

/** Unknown legacy possessions remain unknown; no armor is awarded on load. */
export function characterEquipment(sheet:Pick<ClassCharacter,'equipment'>):CharacterEquipment {
 return structuredClone(sheet.equipment??{armor:null,shield:false,weapon:null,hands:1});
}
export function validateEquipment(e:CharacterEquipment):void {
 if(!e||e.armor!==null&&!Object.hasOwn(CHARACTER_ARMOR,e.armor)||typeof e.shield!=='boolean'||![1,2].includes(e.hands)||e.weapon!==null&&!Object.hasOwn(CHARACTER_WEAPONS,e.weapon))throw new RangeError('Invalid equipped item identity or grip');
 const w=e.weapon===null?null:CHARACTER_WEAPONS[e.weapon];
 if(e.shield&&e.hands===2||w?.grip==='two'&&e.hands!==2||w?.grip==='one'&&e.hands!==1||!w&&e.hands!==1)throw new RangeError('Shield and weapon grip require available hands');
 if(e.offhand&&(!['dagger','sickle','shortsword'].includes(e.offhand)||!w?.light||e.hands!==1||e.shield))throw new RangeError('A second Light weapon requires a wielded Light primary weapon and a free hand');
 const held=e.heldItem;
 if(held&&(!HANDHELD_SUPPLIES.includes(held.id)||!['right','left'].includes(held.hand)))throw new RangeError('Invalid held supply');
 if(held&&(held.hand==='right'&&e.weapon||held.hand==='left'&&(e.shield||e.offhand)||e.weapon&&e.hands===2))throw new RangeError('Held supply requires its own free hand');
 const occupied=(e.weapon?e.hands:0)+Number(e.shield)+Number(Boolean(e.offhand))+Number(Boolean(held));
 if(occupied>2)throw new RangeError('Equipment requires available hands');
 const m=e.material;
 if(m){
  if(!Object.hasOwn(materialCosts,m.kind)||!Object.hasOwn(materialCosts[m.kind],m.form)||materialCosts[m.kind][m.form]!==m.valueGp||!['held','worn','carried'].includes(m.access)||m.access==='worn'&&m.form!=='amulet'&&m.form!=='pouch')throw new RangeError('Invalid material component equipment');
  const sharedStaff=m.form==='quarterstaff'&&e.weapon==='quarterstaff';
  const occupied=(e.weapon?e.hands:0)+(e.shield?1:0)+Number(Boolean(e.offhand))+Number(Boolean(held))+(m.access==='held'&&!sharedStaff?1:0);
  if(occupied>2)throw new RangeError('Material focus requires an available hand');
 }

}
/** Explicit starting package A selections (only the equipped subset, not a full inventory).
 * https://www.dndbeyond.com/sources/dnd/br-2024/character-classes */
export function startingEquipment(classId:ClassId):CharacterEquipment {
 const selected:Record<ClassId,CharacterEquipment>={
  barbarian:{armor:null,shield:false,weapon:'greataxe',hands:2},
  bard:{armor:'leather',shield:false,weapon:'dagger',hands:1,material:{kind:'musical-instrument',form:'lute',access:'held',valueGp:35}},
  cleric:{armor:'chain-shirt',shield:true,weapon:'mace',hands:1,material:{kind:'holy-symbol',form:'amulet',access:'worn',valueGp:5}},
  druid:{armor:'leather',shield:true,weapon:'quarterstaff',hands:1,material:{kind:'druidic-focus',form:'quarterstaff',access:'held',valueGp:5}},
  fighter:{armor:'chain-mail',shield:false,weapon:'greatsword',hands:2},
  monk:{armor:null,shield:false,weapon:'spear',hands:2},
  paladin:{armor:'chain-mail',shield:true,weapon:'longsword',hands:1,material:{kind:'holy-symbol',form:'amulet',access:'worn',valueGp:5}},
  ranger:{armor:'studded-leather',shield:false,weapon:'longbow',hands:2,material:{kind:'druidic-focus',form:'mistletoe',access:'carried',valueGp:1}},
  rogue:{armor:'leather',shield:false,weapon:'shortsword',hands:1},
  sorcerer:{armor:null,shield:false,weapon:'dagger',hands:1,material:{kind:'arcane-focus',form:'crystal',access:'held',valueGp:10}},
  warlock:{armor:'leather',shield:false,weapon:'dagger',hands:1,material:{kind:'arcane-focus',form:'orb',access:'held',valueGp:20}},
  wizard:{armor:null,shield:false,weapon:'dagger',hands:1,material:{kind:'arcane-focus',form:'quarterstaff',access:'held',valueGp:5}},
 };
 return structuredClone(selected[classId]);
}
export function equipCharacter(sheet:ClassCharacter,equipment:CharacterEquipment):ClassCharacter {
 validateEquipment(equipment);return {...structuredClone(sheet),equipment:structuredClone(equipment)};
}
/** Wearing armor selects its formula; Unarmored Defense cannot override worn armor.
 * An untrained shield disables Monk Defense but contributes no shield AC. */
export function characterArmorClass(sheet:ClassCharacter):number {
 const e=characterEquipment(sheet);validateEquipment(e);
 const dex=modifier(sheet.abilities.dex),catalogShield=e.shield?srdArmor('shield'):null;
 if(catalogShield){assertSrdOverlap('shield','category',catalogShield.category,'shield');assertSrdOverlap('shield','isBonusAc',catalogShield.isBonusAc,true);assertSrdOverlap('shield','baseAc',catalogShield.baseAc,2);}
 const shield=e.shield&&sheet.armorProficiencies.includes('shield')?(catalogShield?.baseAc??2):0;
 if(e.armor!==null){const a=CHARACTER_ARMOR[e.armor];return a.base+(a.training==='heavy'?0:a.dexCap===null?dex:Math.min(dex,a.dexCap))+shield;}
 const formulas=sheet.armorClassOptions.filter(option=>!e.shield||option.allowsShield);
 return Math.max(...formulas.map(option=>option.value))+shield;
}
