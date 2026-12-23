import { SpellSchema, MonsterSchema, type SrdEntity } from '../srd-catalog/schema.ts';
import { normalizeSpellToAetherion, normalizeMonsterToAetherion } from './normalizers.ts';
import { ABILITIES } from '../../packages/rules-engine/index.ts';
import { CREATURE_TYPES, MONSTER_SIZES, MOVEMENT_MODES, EVENT_DAMAGE_TYPES } from '../../packages/rules-engine/events.ts';

import type {PartyWeapon} from '../party-combat-rules.ts';

export interface GateViolation { id: string; entityType: 'spell' | 'monster'; error: string }
export type NativeSpell = ReturnType<typeof normalizeSpellToAetherion> & {
  kind: 'spell'; executionScope: 'cast-metadata'; effectExecutable: false;
};
export type NativeMonster = ReturnType<typeof normalizeMonsterToAetherion> & {
  kind: 'monster'; executionScope: 'statblock-metadata'; effectExecutable: false; weaponProfiles:PartyWeapon[];
};
export type NativeGateResult = {status:'accepted';value:NativeSpell|NativeMonster} | {status:'rejected'|'reference';issues:string[]};
const unique = (issues: string[]) => [...new Set(issues)];
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const integer = (value: unknown, minimum = Number.MIN_SAFE_INTEGER): value is number => finite(value) && Number.isSafeInteger(value) && value >= minimum;

/** Cast admission metadata is distinct from an executable spell effect. */
export function validateAetherionSpellContract(spell: ReturnType<typeof normalizeSpellToAetherion>): string[] {
  const issues:string[]=[];
  if (!spell.id) issues.push('SPELL_ID_MISSING');
  if (!integer(spell.level,0) || spell.level > 9) issues.push('SPELL_LEVEL_INVALID');
  if (typeof spell.combatCastable!=='boolean' || (spell.combatCastable ? !['action','bonusAction','reaction'].includes(String(spell.cost)) : spell.cost!==null)) issues.push('SPELL_ACTION_INVALID');
  if (!finite(spell.castingTimeMinutes) || spell.castingTimeMinutes <= 0 || spell.combatCastable&&spell.castingTimeMinutes!==0.1) issues.push('SPELL_CASTING_TIME_UNSUPPORTED');
  const rangeValid=spell.rangeKind==='self'?spell.range===0
    :spell.rangeKind==='touch'?spell.range===5
    :spell.rangeKind==='ranged'?finite(spell.range)&&spell.range>=0
    :['sight','unlimited','special'].includes(spell.rangeKind)&&spell.range===null;
  if (!rangeValid) issues.push('SPELL_RANGE_UNSUPPORTED');
  if (!Array.isArray(spell.components) || !spell.components.length || spell.components.some(c=>!['V','S','M'].includes(c))) issues.push('SPELL_COMPONENTS_INVALID');
  const durationValid=spell.durationKind==='instantaneous'?spell.duration===0
    :spell.durationKind==='timed'?finite(spell.duration)&&spell.duration>0
    :['until_dispelled','until_dispelled_or_triggered','special'].includes(spell.durationKind)&&spell.duration===null;
  if (!durationValid) issues.push('SPELL_DURATION_UNSUPPORTED');
  if (spell.concentrationRequired===true && (spell.durationKind!=='timed'||spell.concentration!==spell.duration)) issues.push('SPELL_CONCENTRATION_UNSUPPORTED');
  if (spell.concentrationRequired===false && spell.concentration!==null) issues.push('SPELL_CONCENTRATION_UNSUPPORTED');
  if (spell.castingModes!==undefined) {
    const modes=spell.castingModes;
    if (!Array.isArray(modes)||modes.length!==2||modes.some(mode=>!mode||typeof mode.id!=='string'||!mode.id||typeof mode.combatCastable!=='boolean')||
        new Set(modes.map(mode=>mode.id)).size!==modes.length||
        modes.some(mode=>!finite(mode.castingTimeMinutes)||mode.castingTimeMinutes<=0||mode.combatCastable&&mode.castingTimeMinutes!==0.1||
          (mode.combatCastable? !['action','bonusAction','reaction'].includes(String(mode.cost)):mode.cost!==null))||
        !modes.some(mode=>mode.cost===spell.cost&&mode.combatCastable===spell.combatCastable&&mode.castingTimeMinutes===spell.castingTimeMinutes))
      issues.push('SPELL_CASTING_MODES_INVALID');
  }
  if (spell.cost === 'reaction' && !spell.reactionTrigger) issues.push('SPELL_REACTION_TRIGGER_MISSING');
  return unique(issues);
}

/** Missing core stats or unparsed attack data stays reference-only. */
export function validateAetherionMonsterContract(monster: ReturnType<typeof normalizeMonsterToAetherion>): string[] {
  const m=monster as unknown as Record<string,unknown>;
  const issues:string[]=[];
  if (!monster.id) issues.push('MONSTER_ID_MISSING');
  if (!(MONSTER_SIZES as readonly unknown[]).includes(monster.size)) issues.push('MONSTER_SIZE_INVALID');
  if (!(CREATURE_TYPES as readonly unknown[]).includes(monster.creatureType)) issues.push('MONSTER_TYPE_INVALID');
  if (!integer(monster.armorClass,0)) issues.push('MONSTER_AC_MISSING');
  if (!integer(monster.maxHitPoints,1)) issues.push('MONSTER_HP_MISSING');
  if (!Object.keys(monster.speeds).length || Object.entries(monster.speeds).some(([mode,speed])=>!(MOVEMENT_MODES as readonly string[]).includes(mode)||!integer(speed,0))) issues.push('MONSTER_SPEEDS_UNSUPPORTED');
  for(const ability of ABILITIES) if(!integer(monster.abilities[ability],1)||Number(monster.abilities[ability])>30) issues.push('MONSTER_ABILITIES_MISSING');
  const saves=m.savingThrows as Record<string,unknown>|null|undefined;
  if (!saves || ABILITIES.some(ability=>!integer(saves[ability]))) issues.push('MONSTER_SAVES_MISSING');
  if (!integer(m.initiativeBonus)) issues.push('MONSTER_INITIATIVE_MISSING');
  // Optional defenses, traits and extra effects remain source metadata. They
  // never become executable defaults or get silently discarded by this gate.
  if (Array.isArray(m.unsupportedEffects) && m.unsupportedEffects.includes('MONSTER_DAMAGE_CONFLICT')) issues.push('MONSTER_DAMAGE_CONFLICT');
  if (!Array.isArray(m.attacks)||!m.attacks.length) issues.push('MONSTER_ATTACKS_UNSUPPORTED');
  return unique(issues);
}

function nativeMonster(record: Extract<SrdEntity,{kind:'monster'}>): NativeGateResult {
  let normalized:ReturnType<typeof normalizeMonsterToAetherion>;
  try { normalized=normalizeMonsterToAetherion(record); } catch { return {status:'rejected',issues:['MONSTER_NORMALIZATION_FAILED']}; }
  const issues=validateAetherionMonsterContract(normalized);
  const m=normalized as unknown as Record<string,unknown>;
  const attacks=(Array.isArray(m.attacks)?m.attacks:[]) as Array<Record<string,unknown>>;
  for(const attack of attacks) {
    if (!integer(attack.bonus) || !integer(attack.dice,0) || (Number(attack.dice)>0 && (!integer(attack.sides,1) || ![4,6,8,10,12,20,100].includes(Number(attack.sides)))) || !integer(attack.flat)) issues.push('MONSTER_ATTACK_DAMAGE_UNSUPPORTED');
    if (!(EVENT_DAMAGE_TYPES as readonly unknown[]).includes(attack.type)) issues.push('MONSTER_ATTACK_TYPE_UNSUPPORTED');
    if (typeof attack.ranged!=='boolean' || !finite(attack.ranged?attack.range:attack.reach) || Number(attack.ranged?attack.range:attack.reach)<0) issues.push('MONSTER_ATTACK_RANGE_UNSUPPORTED');
    if (Array.isArray(attack.unsupported) && attack.unsupported.some(code=>['MONSTER_DAMAGE_CONFLICT','ATTACK_DISTANCE_UNIT_UNSUPPORTED','ATTACK_DISTANCE_INVALID','MULTIPLE_ATTACK_MODES','INCOMPLETE_STRUCTURED_ATTACK','ATTACK_DISTANCE_UNKNOWN'].includes(String(code)))) issues.push('MONSTER_ATTACK_METADATA_UNRELIABLE');
  }
  if(issues.length) return {status:'reference',issues:unique(issues)};
  // Each profile is only the base hit. Do not grant riders, recharge or a multiattack.
  const weaponProfiles:PartyWeapon[]=[];
  for(const a of normalized.attacks){
    const range=a.ranged?a.range:a.reach;
    const longRange=a.ranged?(a.longRange??range):range;
    if(!a.name||range===null||longRange===null||longRange<range||a.type===null||a.ranged===null||
       a.dice===null||a.sides===null||a.bonus===null||a.flat===null)
      return {status:'reference',issues:['MONSTER_PARTY_WEAPON_INCOMPLETE']};
    weaponProfiles.push({name:a.name,count:a.dice,sides:a.sides,flat:a.flat,bonus:a.bonus,
      range,longRange,type:a.type,ranged:a.ranged});
  }
  return {status:'accepted',value:{...normalized,weaponProfiles,kind:'monster',executionScope:'statblock-metadata',effectExecutable:false}};
}

/** Exactly one canonical typed database entity enters this pure adapter. */
export function toNative(record:SrdEntity):NativeGateResult {
  if(!record||typeof record!=='object'||Array.isArray(record))return {status:'rejected',issues:['SRD_ENTITY_SCHEMA_INVALID']};
  if(record.license!=='CC-BY-4.0') return {status:'rejected',issues:['SRD_LICENSE_INVALID']};
  // Wrappers are accepted by the standalone normalizer, not by this gate's
  // one-canonical-entity contract. They must not override validated top-level facts.
  if(Object.hasOwn(record,'data')||Object.hasOwn(record,'mechanics'))return {status:'rejected',issues:['SRD_NESTED_ENTITY_UNSUPPORTED']};
  if(record.kind==='spell') {
    const parsed=SpellSchema.safeParse(record);
    if(!parsed.success) return {status:'rejected',issues:['SRD_SPELL_SCHEMA_INVALID']};
    let normalized:ReturnType<typeof normalizeSpellToAetherion>;
    try {normalized=normalizeSpellToAetherion(parsed.data);} catch {return {status:'rejected',issues:['SPELL_NORMALIZATION_FAILED']};}
    const issues=validateAetherionSpellContract(normalized);
    if(issues.length) return {status:'reference',issues};
    return {status:'accepted',value:{...normalized,kind:'spell',executionScope:'cast-metadata',effectExecutable:false}};
  }
  if(record.kind==='monster') {
    const parsed=MonsterSchema.safeParse(record);
    if(!parsed.success) return {status:'rejected',issues:['SRD_MONSTER_SCHEMA_INVALID']};
    return nativeMonster(parsed.data);
  }
  return {status:'reference',issues:['UNHANDLED_ENTITY_KIND']};
}
