import {ArmorSchema,GearSchema,WeaponSchema,type ArmorEntry,type GearEntry,type WeaponEntry} from '../srd-catalog/schema.ts';
import {parseDiceNotation} from '../../packages/rules-engine/dice.ts';
import type {DamageType} from '../../packages/rules-engine/damage.ts';
import type {WeaponMastery} from '../../packages/rules-engine/index.ts';

export type NativeWeapon = {
 name:string;count:number;sides:number|null;fixedDamage?:number;ability:'str'|'dex';range:number;longRange:number;
 type:DamageType;ranged:boolean;grip:'one'|'two'|'versatile';versatileSides?:number;
 finesse:boolean;light:boolean;mastery:WeaponMastery;category:'simple'|'martial';
};
export type NativeArmor = {training:'light'|'medium'|'heavy';base:number;dexCap:number|null};
export type NativeMarket = {en:string;ru:string|null;cp:number;lb:number|null;weapon?:string;armor?:string};
export type NativeEquipmentValue = {
 id:string;kind:'weapon'|'armor'|'gear';weapon?:NativeWeapon;armor?:NativeArmor;
 shield?:{bonusAc:number;donTime:'1 Utilize Action';doffTime:'1 Utilize Action'};
 market?:NativeMarket;marketIssues?:string[];properties?:string[];
 thrownRange?:{range:number;longRange:number};donTime?:string|null;doffTime?:string|null;
};
export type NativeEquipmentResult = {status:'accepted';value:NativeEquipmentValue}|{status:'rejected'|'reference';issues:string[]};
const reject=(...issues:string[]):NativeEquipmentResult=>({status:'rejected',issues});
const reference=(...issues:string[]):NativeEquipmentResult=>({status:'reference',issues});
// Only documented identity aliases are shortened. Arbitrary '-armor' suffixes
// must not silently turn a new item into an existing equipped identity.
const ARMOR_IDS:Readonly<Record<string,string>>={
 'padded-armor':'padded',padded:'padded','leather-armor':'leather',leather:'leather',
 'studded-leather-armor':'studded-leather','studded-leather':'studded-leather',
 'hide-armor':'hide',hide:'hide','chain-shirt':'chain-shirt','scale-mail':'scale-mail',
 breastplate:'breastplate','half-plate-armor':'half-plate','half-plate':'half-plate',
 'ring-mail':'ring-mail','chain-mail':'chain-mail','splint-armor':'splint',splint:'splint',
 'plate-armor':'plate',plate:'plate',shield:'shield',
};
const WEAPON_PROPERTIES=new Set(['ammunition','finesse','heavy','light','loading','reach','thrown','two-handed','versatile']);
function dice(formula:string):{count:number;sides:number}|null {
 const expression=parseDiceNotation(formula);
 if(expression.terms.length!==1||expression.modifier!==0)return null;
 const term=expression.terms[0];
 if(term.keepHighest!==null||term.keepLowest!==null)return null;
 return {count:term.count,sides:term.sides};
}
function market(entry:WeaponEntry|ArmorEntry|GearEntry,id:string,rawRu:unknown):Pick<NativeEquipmentValue,'market'|'marketIssues'> {
 if(entry.costCp===null)return {marketIssues:['MISSING_MARKET_PRICE']};
 if(!Number.isSafeInteger(entry.costCp)||entry.costCp<=0)return {marketIssues:['UNSUPPORTED_MARKET_PRICE']};
 // Missing translations remain missing. The UI may explicitly display en.
 const ru=typeof rawRu==='string'&&/[а-яё]/iu.test(rawRu)?rawRu.trim():null;
 const value:NativeMarket={en:entry.nameEn,ru,cp:entry.costCp,lb:entry.weightLb};
 if(entry.kind==='weapon')value.weapon=id;
 if(entry.kind==='armor'&&entry.category!=='shield')value.armor=id;
 return {market:value};
}

/** Format admission only. Accepted profiles do not register new equipped IDs,
 * merchant stock, property effects, or translations in the running campaign.
 */
export function toNativeEquipment(record:unknown):NativeEquipmentResult {
 if(!record||typeof record!=='object'||Array.isArray(record))return reject('INVALID_EQUIPMENT_RECORD');
 const raw=record as Record<string,unknown>;
 if(!['weapon','armor','gear'].includes(String(raw.kind)))return reference('UNSUPPORTED_EQUIPMENT_KIND');
 if(raw.nameRu!==undefined&&raw.nameRu!==null&&typeof raw.nameRu!=='string')return reject('INVALID_RU_NAME');
 const parsed=raw.kind==='weapon'?WeaponSchema.safeParse(raw):raw.kind==='armor'?ArmorSchema.safeParse(raw):GearSchema.safeParse(raw);
 if(!parsed.success)return reject('EQUIPMENT_SCHEMA_INVALID');
 const entry=parsed.data as WeaponEntry|ArmorEntry|GearEntry;
 if(entry.costCp!==null&&!Number.isSafeInteger(entry.costCp))return reject('INVALID_MARKET_PRICE');
 if(entry.kind==='gear') {
  const economic=market(entry,entry.slug,raw.nameRu);
  if(!economic.market)return reference(...economic.marketIssues!);
  return {status:'accepted',value:{id:entry.slug,kind:'gear',...economic}};
 }
 if(entry.kind==='armor') {
  if(!Object.hasOwn(ARMOR_IDS,entry.slug))return reference('UNSUPPORTED_ARMOR_ID');
  const id=ARMOR_IDS[entry.slug],economic=market(entry,id,raw.nameRu);
  if(entry.category==='shield') {
   if(id!=='shield'||entry.nameEn!=='Shield'||entry.baseAc!==2||!entry.isBonusAc||entry.addsDexMod||entry.dexModCap!==null||entry.strMinimum!==null||entry.stealthDisadvantage)return reject('INVALID_SHIELD_PROFILE');
   if(entry.donTime===null||entry.doffTime===null)return reference('MISSING_SHIELD_TIMING');
   if(entry.donTime!=='1 Utilize Action'||entry.doffTime!=='1 Utilize Action')return reference('UNSUPPORTED_SHIELD_TIMING');
   return {status:'accepted',value:{id,kind:'armor',shield:{bonusAc:entry.baseAc,donTime:entry.donTime,doffTime:entry.doffTime},...economic}};
  }
  if(id==='shield'||entry.isBonusAc||entry.baseAc<=0)return reject('INVALID_ARMOR_PROFILE');
  const dexValid=entry.category==='light'?entry.addsDexMod&&entry.dexModCap===null
   :entry.category==='medium'?entry.addsDexMod&&entry.dexModCap===2:!entry.addsDexMod&&(entry.dexModCap===null||entry.dexModCap===0);
  if(!dexValid)return reject('INVALID_ARMOR_DEX_FORMULA');
  return {status:'accepted',value:{id,kind:'armor',armor:{training:entry.category,base:entry.baseAc,dexCap:entry.addsDexMod?entry.dexModCap:0},
   donTime:entry.donTime,doffTime:entry.doffTime,...economic}};
 }
 if(entry.properties.some(property=>!WEAPON_PROPERTIES.has(property)))return reference('UNSUPPORTED_WEAPON_PROPERTY');
 if(new Set(entry.properties).size!==entry.properties.length)return reject('DUPLICATE_WEAPON_PROPERTY');
 let damage:{count:number;sides:number|null;fixedDamage?:number}|null,versatile:{count:number;sides:number}|null=null;
 if(/^[1-9]\d*$/.test(entry.damageDice.trim())){
  const fixedDamage=Number(entry.damageDice.trim());
  if(!Number.isSafeInteger(fixedDamage))return reject('INVALID_WEAPON_DICE');
  damage={count:0,sides:null,fixedDamage};
  if(entry.versatileDice!==null)return reject('INCONSISTENT_VERSATILE_DICE');
 }else{
  try {
   damage=dice(entry.damageDice);
   if(entry.versatileDice!==null)versatile=dice(entry.versatileDice);
  }catch(error){if(error instanceof SyntaxError||error instanceof RangeError||error instanceof TypeError)return reject('INVALID_WEAPON_DICE');throw error;}
 }
 if(!damage)return reference('UNSUPPORTED_WEAPON_DICE');
 const properties=new Set(entry.properties),ranged=entry.category.endsWith('_ranged'),finesse=properties.has('finesse');
 if(properties.has('two-handed')&&properties.has('versatile'))return reject('CONFLICTING_WEAPON_GRIP');
 if(properties.has('versatile')!==(entry.versatileDice!==null))return reject('INCONSISTENT_VERSATILE_DICE');
 if(entry.versatileDice!==null&&(!versatile||versatile.count!==1||damage.count!==1))return reference('UNSUPPORTED_VERSATILE_DICE');
 if(versatile&&(damage.sides===null||versatile.sides<damage.sides))return reject('INVALID_VERSATILE_DAMAGE');
 if((ranged||properties.has('thrown'))&&(entry.rangeNormalFt===null||entry.rangeLongFt===null))return reference('MISSING_WEAPON_RANGE');
 if((entry.rangeNormalFt!==null&&entry.rangeNormalFt<=0)||(entry.rangeLongFt!==null&&entry.rangeLongFt<=0)||entry.rangeNormalFt!==null&&entry.rangeLongFt!==null&&entry.rangeLongFt<entry.rangeNormalFt)return reject('INVALID_WEAPON_RANGE');
 if(ranged&&properties.has('reach'))return reject('CONFLICTING_WEAPON_RANGE');
 if(!ranged&&!properties.has('thrown')&&(entry.rangeNormalFt!==null||entry.rangeLongFt!==null))return reject('CONFLICTING_WEAPON_RANGE');
 // SRD standard melee reach is five feet; Reach adds five. A Thrown range
 // belongs to a different attack mode and never replaces ordinary melee reach.
 const reach=properties.has('reach')?10:5;
 const weapon:NativeWeapon={name:entry.nameEn,count:damage.count,sides:damage.sides,...(damage.fixedDamage!==undefined?{fixedDamage:damage.fixedDamage}:{}),ability:ranged||finesse?'dex':'str',
  range:ranged?entry.rangeNormalFt!:reach,longRange:ranged?entry.rangeLongFt!:reach,type:entry.damageType,ranged,
  grip:properties.has('two-handed')?'two':properties.has('versatile')?'versatile':'one',
  ...(versatile?{versatileSides:versatile.sides}:{}),finesse,light:properties.has('light'),mastery:entry.mastery,category:entry.category.startsWith('simple_')?'simple':'martial'};
 const value:NativeEquipmentValue={id:entry.slug,kind:'weapon',weapon,properties:[...entry.properties],...market(entry,entry.slug,raw.nameRu)};
 if(properties.has('thrown'))value.thrownRange={range:entry.rangeNormalFt!,longRange:entry.rangeLongFt!};
 return {status:'accepted',value};
}
