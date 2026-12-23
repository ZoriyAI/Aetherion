/** Thin adapters for exact, licensed local catalog identities.
 * Authored mechanics remain explicit when the partial catalog has no entry.
 * Text descriptions never become executable effects by inference.
 */
import {srdCatalog} from './srd-catalog/runtime.ts';
import type {NativeEquipmentValue} from './srd-adapter/equipment.ts';
import type {NativeSpell,NativeMonster} from './srd-adapter/combat-contract-gate.ts';

/** Only the active snapshot's gated projection. Undefined means a legacy file,
 * null means a known source record was not admitted for this purpose. */
export function nativeFields(kind:'spell',slug:string):NativeSpell|null|undefined;
export function nativeFields(kind:'monster',slug:string):NativeMonster|null|undefined;
export function nativeFields(kind:'weapon'|'armor'|'gear',slug:string):NativeEquipmentValue|null|undefined;
export function nativeFields(kind:'spell'|'monster'|'gear'|'weapon'|'armor',slug:string){
 const catalog=srdCatalog();
 if(!catalog?.hasNativeIndex())return undefined;
 const repo=catalog.repository;
 if(kind==='spell')return repo.getSpellBySlug(slug);
 if(kind==='monster')return repo.getMonsterBySlug(slug);
 return repo.getEquipmentBySlug(kind,slug);
}
import {ArmorSchema,WeaponSchema,SpellSchema,MonsterSchema,type ArmorEntry,type WeaponEntry,type SpellEntry,type MonsterEntry} from './srd-catalog/schema.ts';
import {CREATURE_TYPES,type CreatureType} from '../packages/rules-engine/events.ts';

function licensed<T extends {sourceDocument:string;license:string;srdVersion:string}>(entry:T):T {
 if(entry.license!=='CC-BY-4.0'||!['srd-2024','srd-5.2','srd-5.2.1'].includes(entry.sourceDocument)||!['5.2','5.2.1'].includes(entry.srdVersion))throw new RangeError('Unlicensed or unsupported SRD mechanics source');
 return entry;
}
export function srdWeapon(slug:string):WeaponEntry|null {
 const item=srdCatalog()?.getItemBySlug(slug);if(!item)return null;
 if(item.kind!=='weapon')throw new RangeError(`SRD weapon identity mismatch: ${slug}`);
 return licensed(WeaponSchema.parse(item.data));
}
export function srdArmor(slug:string):ArmorEntry|null {
 const item=srdCatalog()?.getItemBySlug(slug);if(!item)return null;
 if(item.kind!=='armor')throw new RangeError(`SRD armor identity mismatch: ${slug}`);
 return licensed(ArmorSchema.parse(item.data));
}
export function srdSpell(slug:string):SpellEntry|null {
 const catalog=srdCatalog();
 // Explicit punctuation alias for the verified Open5e 2024 canonical key.
 const alias=slug==='blindness-deafness'?'blindnessdeafness':null;
 const entry=catalog?.getSpellBySlug(slug)??(alias?catalog?.getSpellBySlug(alias):null);
 return entry?licensed(SpellSchema.parse(entry.data)):null;
}
export function srdMonster(slug:string):MonsterEntry|null {
 const entry=srdCatalog()?.getMonsterBySlug(slug);return entry?licensed(MonsterSchema.parse(entry.data)):null;
}
export function assertSrdOverlap(identity:string,field:string,actual:unknown,expected:unknown):void {
 if(JSON.stringify(actual)!==JSON.stringify(expected))throw new RangeError(`SRD mechanics conflict: ${identity}.${field}`);
}
/** Lazy getters keep existing record consumers on the current initialized catalog. */
export function catalogMechanicsRecord<T extends object>(authored:T,resolve:(id:string,value:T[keyof T])=>T[keyof T]):T {
 const result={} as T;
 for(const id of Object.keys(authored))Object.defineProperty(result,id,{enumerable:true,configurable:false,get:()=>resolve(id,authored[id as keyof T])});
 return result;
}
export function srdCreatureType(entry:MonsterEntry):CreatureType {
 const type=CREATURE_TYPES.find(t=>t.toLowerCase()===entry.creatureType.toLowerCase());
 if(!type)throw new RangeError(`Unsupported SRD creature type: ${entry.slug}/${entry.creatureType}`);
 return type;
}
/** Only an explicit source binding can identify an official monster. */
export function boundSrdMonster(source:string):MonsterEntry|null {
 if(!source.startsWith('srd-catalog:'))return null;
 const slug=source.slice('srd-catalog:'.length),entry=srdMonster(slug);
 if(!entry)throw new RangeError(`Unavailable explicit SRD monster: ${slug}`);
 return entry;
}

export type SrdCastingTime={kind:'action'|'bonusAction'|'reaction';ritualOption:boolean}|{kind:'minutes';minutes:number;ritualOption:boolean};
/** Interpret supported provider enums and book text without altering canonical data. */
export function parseSrdCastingTime(text:string):SrdCastingTime {
 const normalized=text.trim().toLowerCase().replace(/-/g,' ').replace(/\s+/g,' ');
 const ritualOption=/ or ritual$/.test(normalized),base=normalized.replace(/ or ritual$/,'');
 if(/^(?:1 )?action$/.test(base))return {kind:'action',ritualOption};
 if(/^(?:1 )?bonus action$/.test(base))return {kind:'bonusAction',ritualOption};
 if(/^(?:1 )?reaction(?:, (?:when|which you take when) .+)?$/.test(base))return {kind:'reaction',ritualOption};
 const duration=/^(\d+)\s*(minute|minutes|hour|hours)$/.exec(base);
 if(duration&&Number(duration[1])>0)return {kind:'minutes',minutes:Number(duration[1])*(duration[2].startsWith('hour')?60:1),ritualOption};
 throw new RangeError(`Unsupported SRD spell casting time: ${text}`);
}
export function srdDurationMinutes(text:string):number {
 const normalized=text.trim().toLowerCase().replace(/^concentration,\s*/,'').replace(/^up to\s+/,'');
 if(normalized==='instantaneous')return 0;
 const duration=/^(\d+)\s*(round|rounds|minute|minutes|hour|hours|day|days)$/.exec(normalized);
 if(!duration)throw new RangeError(`Unsupported SRD spell duration: ${text}`);
 const multiplier=duration[2].startsWith('round')?0.1:duration[2].startsWith('hour')?60:duration[2].startsWith('day')?1440:1;
 return Number(duration[1])*multiplier;
}
