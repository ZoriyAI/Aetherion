/** Source-preserving adapters. Unknown values stay null; textual rules are never
 * promoted into executable combat effects without structured evidence. */
export type AetherionSpellCost='action'|'bonusAction'|'reaction';
export type AetherionAbility='str'|'dex'|'con'|'int'|'wis'|'cha';
export type AetherionDamageType='acid'|'bludgeoning'|'cold'|'fire'|'force'|'lightning'|'necrotic'|'piercing'|'poison'|'psychic'|'radiant'|'slashing'|'thunder';
export type AetherionWeaponMastery='cleave'|'graze'|'nick'|'push'|'sap'|'slow'|'topple'|'vex';
type Dict=Record<string,unknown>;
const object=(v:unknown):Dict=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Dict:{};
const text=(v:unknown):string=>typeof v==='string'?v.trim():'';
const label=(v:unknown):string=>typeof v==='string'?v:text(object(v).key??object(v).index??object(v).name);
const finite=(v:unknown):number|null=>typeof v==='number'&&Number.isFinite(v)?v:null;
const integer=(v:unknown,min=-Infinity):number|null=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min?v:null;
const bool=(v:unknown):boolean|null=>typeof v==='boolean'?v:null;
const id=(v:unknown)=>text(v).replace(/^srd-(?:2024|5\.2(?:\.1)?)_/, '');
function source(raw:Dict):{canonical:Dict;upstream:Dict;value:Dict}{
 const canonical={...raw,...object(raw.data),...object(raw.mechanics)};
 const upstream=object(object(canonical.provenance).upstream);
 return {canonical,upstream,value:{...upstream,...canonical}};
}
export type NormalizedCastingMode = {id:string;cost:AetherionSpellCost|null;castingTimeMinutes:number;combatCastable:boolean};
export interface NormalizedCastingTime {cost:AetherionSpellCost|null;castingTimeMinutes:number;combatCastable:boolean;reactionTrigger:string|null;castingModes?:NormalizedCastingMode[];raw:string;}
export function normalizeSpellCastingTime(rawInput:unknown):NormalizedCastingTime{
 const raw=text(rawInput),low=raw.toLowerCase().replace(/bonusAction/gi,'bonus action').replace(/[_-]/g,' ').replace(/\s+/g,' ');
 const base=low.replace(/\s+or\s+ritual$/,'');
 const result=(cost:AetherionSpellCost|null,minutes:number,trigger:string|null=null):NormalizedCastingTime=>({cost,castingTimeMinutes:minutes,combatCastable:cost!==null,reactionTrigger:trigger,raw});
 if(/^(?:1\s+)?(?:bonus action|бонусное действие)$/.test(base))return result('bonusAction',0.1);
 if(/^(?:1\s+)?(?:action|действие)$/.test(base))return result('action',0.1);
 if(/^(?:1\s+)?(?:reaction|реакция)(?:[,;:]\s*(?:which you take when|when|когда)\s+.+)?$/.test(base)){
  const match=raw.match(/(?:reaction|реакция)[,;:]\s*(.+)$/i);return result('reaction',0.1,match?match[1].trim():null);
 }
 const duration=/^(\d+)\s*(minutes?|mins?|hours?|hrs?|days?|rounds?|мин(?:ута|уты|ут)?|час(?:а|ов)?|день|дня|дней|раунд(?:а|ов)?)$/.exec(base);
 if(duration&&Number(duration[1])>0){
  const n=Number(duration[1]),u=duration[2],minutes=n*(/^(?:hour|hr|час)/.test(u)?60:/^(?:day|день|дня|дней)/.test(u)?1440:/^(?:round|раунд)/.test(u)?0.1:1);
  // Even one full round is not interchangeable with the Action casting time.
  return result(null,minutes);
 }
 if(/^(?:1\s+)?action\s*\(overgrowth\)\s+or\s+8\s*hours?\s*\(enrichment\)$/.test(base)){
  return {cost:'action',castingTimeMinutes:0.1,combatCastable:true,reactionTrigger:null,castingModes:[{id:'overgrowth',cost:'action',castingTimeMinutes:0.1,combatCastable:true},{id:'enrichment',cost:null,castingTimeMinutes:480,combatCastable:false}],raw};
 }
 throw new RangeError(`Unrecognized casting_time format: ${raw||'<missing>'}`);
}
export type NormalizedRange={rangeFt:number|null;rangeKind:'self'|'touch'|'ranged'|'sight'|'unlimited'|'special'|'unknown'};
export function normalizeSpellRangeFt(rawInput:unknown):NormalizedRange{
 if(typeof rawInput==='number'){
  if(!Number.isFinite(rawInput)||rawInput<0)throw new RangeError('Invalid numeric spell range');
  return {rangeFt:rawInput,rangeKind:rawInput===0?'unknown':'ranged'};
 }
 const low=text(rawInput).toLowerCase();
 if(/^(?:self|на себя)$/.test(low))return {rangeFt:0,rangeKind:'self'};
 if(/^(?:touch|касание)$/.test(low))return {rangeFt:5,rangeKind:'touch'};
 if(/^(?:sight|в пределах видимости)$/.test(low))return {rangeFt:null,rangeKind:'sight'};
 if(/^(?:unlimited|неограниченная)$/.test(low))return {rangeFt:null,rangeKind:'unlimited'};
 if(/^(?:special|особая)$/.test(low))return {rangeFt:null,rangeKind:'special'};
 if(!low)return {rangeFt:null,rangeKind:'unknown'};
 const distance=/^(\d+(?:\.\d+)?)\s*(feet|foot|ft\.?|фут(?:а|ов)?|фт|miles?|мил(?:я|и|ь)?)$/.exec(low);
 if(distance)return {rangeFt:Number(distance[1])*(/^(?:mile|мил)/.test(distance[2])?5280:1),rangeKind:'ranged'};
 throw new RangeError(`Unrecognized spell range: ${String(rawInput)}`);
}
export type NormalizedDurationKind='instantaneous'|'timed'|'until_dispelled'|'until_dispelled_or_triggered'|'special'|'unknown';
export function classifyDurationKind(rawInput:unknown):NormalizedDurationKind{
 if(typeof rawInput==='number')return Number.isFinite(rawInput)&&rawInput>=0?(rawInput===0?'instantaneous':'timed'):'unknown';
 const raw=text(rawInput).toLowerCase();
 const withoutConcentration=raw.replace(/^(?:concentration|концентрация)[,:]?\s*/,'');
 const low=withoutConcentration.replace(/^(?:up to|до)\s+/,'');
 const unbounded=low===withoutConcentration;
 if(unbounded&&/^(?:instantaneous|мгновенно|мгновенная)$/.test(low))return 'instantaneous';
 if(unbounded&&/^(?:until dispelled or triggered|пока не рассеяно или не сработает)$/.test(low))return 'until_dispelled_or_triggered';
 if(unbounded&&/^(?:until dispelled|пока не рассеяно)$/.test(low))return 'until_dispelled';
 if(unbounded&&/^(?:special|особая)$/.test(low))return 'special';
 if(/^(\d+)\s*(rounds?|minutes?|mins?|hours?|hrs?|days?|раунд(?:а|ов)?|мин(?:ута|уты|ут)?|час(?:а|ов)?|день|дня|дней)$/.test(low))return 'timed';
 return 'unknown';
}
export function normalizeDurationMinutes(rawInput:unknown,isConcentration=false):{durationMinutes:number|null;concentrationMinutes?:number|null}{
 let durationMinutes:number|null=null;
 if(typeof rawInput==='number'){
  if(!Number.isFinite(rawInput)||rawInput<0)throw new RangeError('Invalid numeric duration');durationMinutes=rawInput;
 }else{
  const raw=text(rawInput).toLowerCase(),conc=isConcentration||/concentration|концентрация/.test(raw);
  const low=raw.replace(/^(?:concentration|концентрация)[,:]?\s*/,'').replace(/^(?:up to|до)\s+/,'');
  if(/^(?:instantaneous|мгновенно|мгновенная)$/.test(low))durationMinutes=0;
  else{
   const m=/^(\d+)\s*(rounds?|minutes?|mins?|hours?|hrs?|days?|раунд(?:а|ов)?|мин(?:ута|уты|ут)?|час(?:а|ов)?|день|дня|дней)$/.exec(low);
   if(m)durationMinutes=Number(m[1])*(/^(?:round|раунд)/.test(m[2])?0.1:/^(?:hour|hr|час)/.test(m[2])?60:/^(?:day|день|дня|дней)/.test(m[2])?1440:1);
  }
  return conc?{durationMinutes,concentrationMinutes:durationMinutes}:{durationMinutes};
 }
 return isConcentration?{durationMinutes,concentrationMinutes:durationMinutes}:{durationMinutes};
}
export function normalizeDiceFormula(rawInput:unknown):{count:number;sides:number|null;flat:number}{
 const s=text(rawInput).toLowerCase().replace(/\s+/g,'');
 const constant=/^[+-]?\d+$/.test(s)?Number(s):null;
 if(constant!==null&&Number.isSafeInteger(constant))return {count:0,sides:null,flat:constant};
 const m=/^(\d+)d(\d+)([+-]\d+)?$/.exec(s);
 if(!m||Number(m[1])<1||Number(m[2])<2||![m[1],m[2],m[3]??'0'].every(v=>Number.isSafeInteger(Number(v))))throw new RangeError(`Invalid dice formula: ${String(rawInput)}`);
 return {count:Number(m[1]),sides:Number(m[2]),flat:m[3]?Number(m[3]):0};
}
export function normalizeDamageType(rawInput:unknown):AetherionDamageType{
 const low=label(rawInput).toLowerCase();
 const allowed=['acid','bludgeoning','cold','fire','force','lightning','necrotic','piercing','poison','psychic','radiant','slashing','thunder'];
 if(!allowed.includes(low))throw new RangeError(`Invalid DamageType: ${String(rawInput)}`);return low as AetherionDamageType;
}
export function normalizeAbility(rawInput:unknown):AetherionAbility{
 const low=label(rawInput).toLowerCase();
 const map:Record<string,AetherionAbility>={str:'str',strength:'str',сила:'str',dex:'dex',dexterity:'dex',ловкость:'dex',con:'con',constitution:'con',телосложение:'con',int:'int',intelligence:'int',интеллект:'int',wis:'wis',wisdom:'wis',мудрость:'wis',cha:'cha',charisma:'cha',харизма:'cha'};
 if(!Object.hasOwn(map,low))throw new RangeError(`Invalid Ability: ${String(rawInput)}`);return map[low];
}
export function normalizeComponents(rawInput:unknown):Array<'V'|'S'|'M'>{
 const components=Array.isArray(rawInput)?rawInput:typeof rawInput==='string'?rawInput.split(/[,\s]+/).filter(Boolean):null;
 if(!components?.length)throw new RangeError('Spell components missing/invalid');
 const map:Record<string,'V'|'S'|'M'>={V:'V',S:'S',M:'M',VERBAL:'V',SOMATIC:'S',MATERIAL:'M'};
 const result=components.map(v=>{const key=text(v).toUpperCase();if(!Object.hasOwn(map,key))throw new RangeError(`Invalid spell component: ${String(v)}`);return map[key];});
 return [...new Set(result)];
}
export function normalizeMonsterSpeeds(rawSpeeds:Record<string,unknown>):Record<string,number>{
 const map:Record<string,string>={walk:'Walk',fly:'Fly',swim:'Swim',climb:'Climb',burrow:'Burrow'};
 const input=object(rawSpeeds),unit=text(input.unit).toLowerCase();if(unit&&!['feet','foot','ft'].includes(unit))throw new RangeError(`Unsupported monster speed unit: ${unit}`);
 const out:Record<string,number>={};
 for(const [key,value] of Object.entries(input)){
  if(['unit','hover'].includes(key.toLowerCase()))continue;
  const canonical=map[key.toLowerCase()];if(!canonical)throw new RangeError(`Unsupported monster speed mode: ${key}`);
  if(value===null||value===undefined)continue;
  const match=typeof value==='string'?/^(\d+(?:\.\d+)?)\s*(?:ft\.?|feet|foot)?$/.exec(value.trim()):null;
  const number=typeof value==='number'?value:match?Number(match[1]):null;
  if(number===null||!Number.isFinite(number)||number<0)throw new RangeError(`Invalid monster speed: ${key}`);
  out[canonical]=number;
 }
 return out;
}
export function toTitleCase(raw:unknown):string{const s=label(raw).trim().toLowerCase();return s?s[0].toUpperCase()+s.slice(1):'';}
export function parseCostToCp(rawCost:unknown):number|null{
 if(typeof rawCost==='number')return Number.isSafeInteger(rawCost)&&rawCost>=0?rawCost:null;
 const m=/^([0-9]+(?:\.[0-9]+)?)\s*(cp|sp|ep|gp|pp)$/i.exec(text(rawCost));
 if(!m)return null;const cp=Number(m[1])*({cp:1,sp:10,ep:50,gp:100,pp:1000}[m[2].toLowerCase()]!);
 return Number.isSafeInteger(cp)&&cp>=0?cp:null;
}
function optionalDamage(raw:unknown):AetherionDamageType|null{if(raw===null||raw===undefined||raw==='')return null;try{return normalizeDamageType(raw);}catch{return null;}}
function optionalDice(raw:unknown):{count:number|null;sides:number|null;flat:number|null}{if(raw===null||raw===undefined||raw==='')return {count:null,sides:null,flat:null};try{return normalizeDiceFormula(raw);}catch{return {count:null,sides:null,flat:null};}}
/** A point of origin is not the radius. Unknown or composite geometry is not a zero-sized blast. */
function normalizeArea(v:Dict) {
 const geometry=object(v.area_of_effect??v.area)
 const shape=text(v.shape_type??geometry.type??geometry.shape).toLowerCase()
 const size=integer(v.shape_size??geometry.size,1)
 const unit=text(v.shape_size_unit??geometry.unit??'feet').toLowerCase()
 if(!['sphere','cube','cone','line','emanation','cylinder'].includes(shape)||size===null||!['feet','ft','foot'].includes(unit))return null
 return {shape,size}
}
export function normalizeSpellToAetherion(raw:Record<string,unknown>){
 const {canonical,upstream,value:v}=source(raw),ct=normalizeSpellCastingTime(v.castingTime??v.casting_time);
 const rangeInput=typeof canonical.range==='string'?canonical.range:canonical.range_text??upstream.range_text??v.range;
 const range=normalizeSpellRangeFt(rangeInput),concentration=bool(v.concentration),dur=normalizeDurationMinutes(v.duration,concentration===true);
 const componentInput=v.components??(['verbal','somatic','material'].every(k=>typeof v[k]==='boolean')?['verbal','somatic','material'].filter(k=>v[k]).map(k=>({verbal:'V',somatic:'S',material:'M'}[k])):undefined);
 const components=normalizeComponents(componentInput),damage=object(v.damage),level=integer(v.level,0);
 const damageFormula=v.damage_dice??v.damageDice??v.damage_roll??object(damage.damage_at_slot_level)[String(level)]??object(v.heal_at_slot_level)[String(level)];
 const dice=optionalDice(damageFormula),types=Array.isArray(v.damage_types)?v.damage_types:[];
 const damageType=optionalDamage(v.damage_type??v.damageType??damage.damage_type??(types.length===1?types[0]:null));
 const abilityRaw=v.save_ability??v.saving_throw_ability??object(v.dc).dc_type;
 let ability:AetherionAbility|null=null;if(abilityRaw)try{ability=normalizeAbility(abilityRaw);}catch{/* Variable effect ability stays unknown in cast metadata. */}
 const classes=Array.isArray(v.classes)?v.classes.map(c=>id(typeof c==='string'?c:object(c).key??object(c).index??object(c).name).toLowerCase()):[];
 return {id:id(v.slug??v.index??v.key),en:text(v.nameEn??v.name),ru:text(v.nameRu)||null,level,range:range.rangeFt,area:normalizeArea(v),rangeKind:range.rangeKind,cost:ct.cost,combatCastable:ct.combatCastable,castingTimeMinutes:ct.castingTimeMinutes,reactionTrigger:ct.reactionTrigger??(text(v.reaction_condition)||null),castingTimeRaw:ct.raw,...(ct.castingModes?{castingModes:ct.castingModes}:{}),components,classes,ritual:bool(v.ritual),concentrationRequired:concentration,concentration:dur.concentrationMinutes??null,duration:dur.durationMinutes,durationKind:classifyDurationKind(v.duration),dice:dice.count,sides:dice.sides,flat:dice.flat,type:damageType,ability,diceFormulaRaw:damageFormula??null,raw:structuredClone(raw)};
}
export type NormalizedAttack={name:string;bonus:number|null;reach:number|null;range:number|null;longRange:number|null;ranged:boolean|null;dice:number|null;sides:number|null;flat:number|null;type:AetherionDamageType|null;extraDamage:Array<{dice:number|null;sides:number|null;flat:number|null;type:AetherionDamageType|null}>;unsupported:string[];raw:Dict};
function structuredAttack(raw:Dict,desc:string):NormalizedAttack{
 const unsupported:string[]=[],reach=finite(raw.reach),range=finite(raw.range),longRange=finite(raw.long_range??raw.longRange),bonus=finite(raw.to_hit_mod??raw.attack_bonus??raw.bonus);
 const count=integer(raw.damage_die_count,0),die=/^d(\d+)$/i.exec(text(raw.damage_die_type));
 const dice=count!==null&&die?{count,sides:Number(die[1]),flat:finite(raw.damage_bonus)}:optionalDice(raw.damage_dice??raw.damageDice);
 const extraDamage:NormalizedAttack['extraDamage']=[];
 if(raw.extra_damage_die_count!==null&&raw.extra_damage_die_count!==undefined){const extraDie=/^d(\d+)$/i.exec(text(raw.extra_damage_die_type));extraDamage.push({dice:integer(raw.extra_damage_die_count,0),sides:extraDie?Number(extraDie[1]):null,flat:finite(raw.extra_damage_bonus),type:optionalDamage(raw.extra_damage_type)});}
 if(Array.isArray(raw.damage))for(const [index,component] of raw.damage.entries()){
  const c=object(component),d=optionalDice(c.damage_dice);if(index===0&&dice.count===null){Object.assign(dice,d);raw={...raw,damage_type:c.damage_type};}else extraDamage.push({dice:d.count,sides:d.sides,flat:d.flat,type:optionalDamage(c.damage_type)});
 }
 const ranged=range!==null&&reach===null?true:reach!==null&&range===null?false:null;
 const simpleDescription=/^(?:Melee|Ranged) Attack Roll: [+-]?\d+, (?:reach \d+ ft\.|range \d+(?:\/\d+)? ft\.) (?:Hit: )?\d+ \(\d+d\d+(?:\s*[+-]\s*\d+)?\) [A-Za-z]+ damage\.?$/i;
 if(desc&&!simpleDescription.test(desc))unsupported.push('UNMAPPED_ATTACK_TEXT');
 if(text(raw.distance_unit)&&!['feet','foot','ft'].includes(text(raw.distance_unit).toLowerCase()))unsupported.push('ATTACK_DISTANCE_UNIT_UNSUPPORTED');
 if([reach,range,longRange].some(n=>n!==null&&n<0))unsupported.push('ATTACK_DISTANCE_INVALID');
 if(reach!==null&&range!==null)unsupported.push('MULTIPLE_ATTACK_MODES');
 if(bonus===null||dice.count===null||dice.flat===null)unsupported.push('INCOMPLETE_STRUCTURED_ATTACK');
 if(range===null&&reach===null)unsupported.push('ATTACK_DISTANCE_UNKNOWN');
 const textDice=[...desc.matchAll(/\b(\d+)d(\d+)\b/gi)].map(m=>({count:Number(m[1]),sides:Number(m[2])}));
 if(textDice.length&&dice.count!==null&&(textDice[0].count!==dice.count||textDice[0].sides!==dice.sides))unsupported.push('MONSTER_DAMAGE_CONFLICT');
 if(textDice.length>1){
  if(extraDamage.length===0)unsupported.push('CONDITIONAL_DAMAGE_UNMAPPED');
  else for(let i=0;i<extraDamage.length;i++)if(textDice[i+1]&&(textDice[i+1].count!==extraDamage[i].dice||textDice[i+1].sides!==extraDamage[i].sides))unsupported.push('MONSTER_DAMAGE_CONFLICT');
 }
 return {name:text(raw.name),bonus,reach,range,longRange,ranged,dice:dice.count,sides:dice.sides,flat:dice.flat,type:optionalDamage(raw.damage_type),extraDamage,unsupported:[...new Set(unsupported)],raw:structuredClone(raw)};
}
export function normalizeMonsterToAetherion(raw:Record<string,unknown>){
 const {canonical,upstream,value:v}=source(raw),scores={...object(v.ability_scores),...object(v.abilities)},saveInput=object(v.savingThrows??v.saving_throws);
 const abilities={} as Record<AetherionAbility,number|null>,savingThrows={} as Record<AetherionAbility,number|null>;
 for(const [short,long] of Object.entries({str:'strength',dex:'dexterity',con:'constitution',int:'intelligence',wis:'wisdom',cha:'charisma'})){
  abilities[short as AetherionAbility]=integer(scores[short]??scores[long]??v[long],1);savingThrows[short as AetherionAbility]=finite(saveInput[short]??saveInput[long]);
 }
 const speeds=normalizeMonsterSpeeds(object(v.speeds??v.speed)),unsupportedEffects:string[]=[];
 const canonicalActions=Array.isArray(canonical.actions)?canonical.actions.map(object):[];
 const actionSource=Array.isArray(upstream.actions)?upstream.actions:Array.isArray(v.actions)?v.actions:[];
 const actions=actionSource.map(item=>{
  const a=object(item),match=canonicalActions.find(c=>text(c.name)===text(a.name)),desc=text(match?.desc??a.desc),actionType=text(a.action_type)||'ACTION';
  const attackRows=Array.isArray(a.attacks)?a.attacks:typeof a.attack_bonus==='number'?[a]:[];
  const attacks=attackRows.map(row=>structuredAttack(object(row),desc));
  if(!attacks.length)unsupportedEffects.push('TEXT_ONLY_ACTION');
  for(const attack of attacks)unsupportedEffects.push(...attack.unsupported);
  if(actionType!=='ACTION')unsupportedEffects.push('NON_ACTION_FEATURE');
  return {name:text(a.name),desc,actionType,attacks,raw:structuredClone(a)};
 });
 for(const key of ['bonusActions','reactions'])if(Array.isArray(canonical[key])&&(canonical[key] as unknown[]).length)unsupportedEffects.push(`UNMAPPED_${key.toUpperCase()}`);
 const traits=Array.isArray(v.traits)?v.traits.length?structuredClone(v.traits):{}:v.traits&&typeof v.traits==='object'?structuredClone(v.traits):null;
 if(Array.isArray(traits)&&traits.length)unsupportedEffects.push('UNMAPPED_TRAITS');
 if(traits===null)unsupportedEffects.push('TRAITS_UNKNOWN');
 if(!actions.length)unsupportedEffects.push('NO_STRUCTURED_ATTACK');
 const defenses=object(v.resistances_and_immunities);
 const defense=(camel:string,snake:string):string[]|null=>{const values=v[camel]??v[snake]??defenses[snake];
  if(!Array.isArray(values))return null;
  if(camel==='conditionImmunities')return values.map(toTitleCase);
  try{return values.map(normalizeDamageType);}catch{unsupportedEffects.push('COMPLEX_DAMAGE_DEFENSE');return null;}};
 const acArray=Array.isArray(v.armor_class)?v.armor_class:[],acRaw=v.ac??v.armorClass??(acArray.length===1?object(acArray[0]).value:!acArray.length?v.armor_class:undefined);
 if(acArray.length>1)unsupportedEffects.push('MULTIPLE_ARMOR_CLASS_OPTIONS');
 return {id:id(v.slug??v.index??v.key),name:text(v.nameEn??v.name),source:text(v.sourceDocument??v.document_key??v.source??object(v.document).key)||null,creatureType:toTitleCase(v.creatureType??v.type)||null,size:toTitleCase(v.size)||null,armorClass:integer(acRaw,1),maxHitPoints:integer(v.hp??v.maxHitPoints??v.hit_points,1),abilities,savingThrows,initiativeBonus:finite(v.initiativeBonus??v.initiative_bonus),speeds,damageImmunities:defense('damageImmunities','damage_immunities'),damageResistances:defense('damageResistances','damage_resistances'),damageVulnerabilities:defense('damageVulnerabilities','damage_vulnerabilities'),conditionImmunities:defense('conditionImmunities','condition_immunities'),traits,actions,attacks:actions.filter(a=>a.actionType==='ACTION').flatMap(a=>a.attacks),unsupportedEffects:[...new Set(unsupportedEffects)],raw:structuredClone(raw)};
}
