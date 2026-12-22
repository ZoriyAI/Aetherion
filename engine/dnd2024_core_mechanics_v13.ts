// AETHERION: Voice of Worlds — PHB/DMG 2024 Core Mechanics Engine (v13.0)
// Weapon Mastery (8), Grapple/Shove 2024 Save, Counterspell 2024 CON Save, Heroic Inspiration,
// Tool+Skill Synergy, Destructible Objects, Cover, Falling, Underwater & 2024 Suffocation,
// Multiclass Spell Slots, Magic Item Last-Charge Destruction.
// Executed on Node.js server; bit-for-bit verified against Python CI.

export type WeaponMasteryType = 'Cleave' | 'Graze' | 'Nick' | 'Push' | 'Sap' | 'Slow' | 'Topple' | 'Vex';
export type ObjectMaterial = 'Cloth' | 'Crystal' | 'Wood' | 'Stone' | 'Iron' | 'Mithral' | 'Adamantine';
export type ObjectSize = 'Tiny' | 'Small' | 'Medium' | 'Large';
export type CoverType = 'None' | 'Half' | 'ThreeQuarters' | 'Total';
export type DamageType =
  | 'Acid' | 'Bludgeoning' | 'Cold' | 'Fire' | 'Force' | 'Lightning'
  | 'Necrotic' | 'Piercing' | 'Poison' | 'Psychic' | 'Radiant' | 'Slashing' | 'Thunder';

export interface WeaponMasteryInput {
  mastery: WeaponMasteryType;
  hit: boolean;
  dealtDamage: boolean;
  abilityMod: number;
  proficiencyBonus: number;
  targetSizeRank: number; // 0=Tiny, 1=Small, 2=Medium, 3=Large, 4=Huge, 5=Gargantuan
  usedMasteryOnceThisTurn: boolean;
}

export interface WeaponMasteryOutcome {
  extraDamage: number;
  extraAttackAllowed: boolean;
  extraAttackUsesBonusAction: boolean;
  pushFeet: number;
  speedPenaltyFeet: number;
  inflictDisadvNextAttack: boolean;
  grantAdvNextAttackVsTarget: boolean;
  toppleConSaveDc: number | null;
}

export interface ObjectDamageInput {
  material: ObjectMaterial;
  size: ObjectSize;
  resilient: boolean;
  damageThreshold: number;
  rawDamage: number;
  damageType: DamageType;
}

export interface ObjectDamageOutcome {
  objectAc: number;
  baseHp: number;
  finalDamage: number;
  destroyed: boolean;
}

export interface UnderwaterAttackInput {
  isRanged: boolean;
  isLongRange: boolean;
  damageType: DamageType;
  hasSwimSpeed: boolean;
}

export interface UnderwaterAttackOutcome {
  autoMiss: boolean;
  hasDisadvantage: boolean;
}

export interface MulticlassInput {
  fullCasterLevels: number;   // Bard, Cleric, Druid, Sorcerer, Wizard
  halfCasterLevels: number;   // Combined Paladin/Ranger levels; SRD 5.2.1 rounds half up.
  thirdCasterLevels: number;  // Eldritch Knight, Arcane Trickster
  extraAttackSources: number; // count of classes granting Extra Attack
}

export interface MulticlassOutcome {
  effectiveCasterLevel: number;
  spellSlots: number[]; // slots for spell levels 1..9
  effectiveExtraAttacks: number; // Extra Attack does NOT stack across classes
}

const MULTICLASS_SLOTS_2024: number[][] = [
  [0,0,0,0,0,0,0,0,0], // 0
  [2,0,0,0,0,0,0,0,0], // 1
  [3,0,0,0,0,0,0,0,0], // 2
  [4,2,0,0,0,0,0,0,0], // 3
  [4,3,0,0,0,0,0,0,0], // 4
  [4,3,2,0,0,0,0,0,0], // 5
  [4,3,3,0,0,0,0,0,0], // 6
  [4,3,3,1,0,0,0,0,0], // 7
  [4,3,3,2,0,0,0,0,0], // 8
  [4,3,3,3,1,0,0,0,0], // 9
  [4,3,3,3,2,0,0,0,0], // 10
  [4,3,3,3,2,1,0,0,0], // 11
  [4,3,3,3,2,1,0,0,0], // 12
  [4,3,3,3,2,1,1,0,0], // 13
  [4,3,3,3,2,1,1,0,0], // 14
  [4,3,3,3,2,1,1,1,0], // 15
  [4,3,3,3,2,1,1,1,0], // 16
  [4,3,3,3,2,1,1,1,1], // 17
  [4,3,3,3,3,1,1,1,1], // 18
  [4,3,3,3,3,2,1,1,1], // 19
  [4,3,3,3,3,2,2,1,1], // 20
];

/**
 * 1. PHB 2024 Weapon Mastery Resolver (all 8 properties).
 */
export function resolveWeaponMastery2024(inp: WeaponMasteryInput): WeaponMasteryOutcome {
  const out: WeaponMasteryOutcome = {
    extraDamage: 0,
    extraAttackAllowed: false,
    extraAttackUsesBonusAction: true,
    pushFeet: 0,
    speedPenaltyFeet: 0,
    inflictDisadvNextAttack: false,
    grantAdvNextAttackVsTarget: false,
    toppleConSaveDc: null,
  };

  if (inp.mastery === 'Graze') {
    if (!inp.hit && inp.abilityMod > 0) {
      out.extraDamage = inp.abilityMod;
    }
    return out;
  }
  if (inp.mastery === 'Nick') {
    if (!inp.usedMasteryOnceThisTurn) {
      out.extraAttackAllowed = true;
      out.extraAttackUsesBonusAction = false; // moves Light extra attack into Attack action
    }
    return out;
  }
  if (!inp.hit) return out;

  if (inp.mastery === 'Cleave' && !inp.usedMasteryOnceThisTurn) {
    out.extraAttackAllowed = true;
    out.extraAttackUsesBonusAction = false;
  } else if (inp.mastery === 'Push' && inp.targetSizeRank <= 3) {
    out.pushFeet = 10;
  } else if (inp.mastery === 'Sap') {
    out.inflictDisadvNextAttack = true;
  } else if (inp.mastery === 'Slow' && inp.dealtDamage) {
    out.speedPenaltyFeet = 10; // non-stacking cap 10 ft
  } else if (inp.mastery === 'Topple') {
    out.toppleConSaveDc = 8 + inp.abilityMod + inp.proficiencyBonus;
  } else if (inp.mastery === 'Vex' && inp.dealtDamage) {
    out.grantAdvNextAttackVsTarget = true;
  }
  return out;
}

/**
 * 2. PHB 2024 Unarmed Strike Grapple / Shove: Target makes STR or DEX Save vs DC = 8 + STR + PB.
 */
export function resolveGrappleOrShove2024(
  attackerStrMod: number,
  attackerPb: number,
  attackerSizeRank: number,
  targetSizeRank: number,
  targetSaveRoll: number
): { validSize: boolean; dc: number; succeeded: boolean } {
  const dc = 8 + attackerStrMod + attackerPb;
  const validSize = targetSizeRank <= attackerSizeRank + 1;
  if (!validSize) return { validSize: false, dc, succeeded: false };
  return { validSize: true, dc, succeeded: targetSaveRoll < dc };
}

/**
 * 3. PHB 2024 Counterspell: Target makes CON Save; if countered, target's spell slot is NOT expended!
 */
export function resolveCounterspell2024(
  counterSpellSaveDc: number,
  targetConSaveRoll: number
): { countered: boolean; targetSlotExpended: boolean } {
  const countered = targetConSaveRoll < counterSpellSaveDc;
  return { countered, targetSlotExpended: !countered };
}

/**
 * 4. PHB 2024 Heroic Inspiration: Max 1 held; duplicate can be passed to an ally.
 */
export function resolveHeroicInspirationGain2024(alreadyHasInspiration: boolean): {
  keptBySelf: boolean;
  canPassToAlly: boolean;
} {
  return { keptBySelf: !alreadyHasInspiration, canPassToAlly: alreadyHasInspiration };
}

/**
 * 5. PHB 2024 Tool + Skill Proficiency Synergy: having both grants Advantage.
 */
export function hasToolSkillAdvantage2024(hasSkillProf: boolean, hasToolProf: boolean): boolean {
  return hasSkillProf && hasToolProf;
}

/**
 * 6. DMG 2024 Destructible Objects: Material AC, Size HP, Poison/Psychic Immunity, Damage Threshold.
 */
export function resolveObjectDamage2024(inp: ObjectDamageInput): ObjectDamageOutcome {
  const acMap: Record<ObjectMaterial, number> = {
    Cloth: 11, Crystal: 13, Wood: 15, Stone: 17, Iron: 19, Mithral: 21, Adamantine: 23,
  };
  const hpFragile: Record<ObjectSize, number> = { Tiny: 2, Small: 3, Medium: 4, Large: 5 };
  const hpResilient: Record<ObjectSize, number> = { Tiny: 5, Small: 10, Medium: 18, Large: 27 };

  const objectAc = acMap[inp.material];
  const baseHp = inp.resilient ? hpResilient[inp.size] : hpFragile[inp.size];

  const damageType = inp.damageType.toLowerCase();
  // Objects are immune to Poison and Psychic damage, regardless of input case.
  if (damageType === 'poison' || damageType === 'psychic') {
    return { objectAc, baseHp, finalDamage: 0, destroyed: false };
  }
  // Doc20 admits the raw instance before applying material vulnerability.
  // A below-threshold hit is immune; vulnerability cannot admit that hit.
  if (inp.damageThreshold > 0 && inp.rawDamage < inp.damageThreshold) {
    return { objectAc, baseHp, finalDamage: 0, destroyed: false };
  }
  let dmg = inp.rawDamage;
  if (inp.material === 'Cloth' && damageType === 'fire') {
    dmg = dmg * 2; // Vulnerability of cloth/paper to Fire
  }
  return { objectAc, baseHp, finalDamage: dmg, destroyed: dmg >= baseHp };
}

/**
 * 7. PHB 2024 Cover & Falling Damage.
 */
export function getCoverBonus2024(cover: CoverType): { acBonus: number; dexSaveBonus: number; directTargetAllowed: boolean } {
  if (cover === 'Half') return { acBonus: 2, dexSaveBonus: 2, directTargetAllowed: true };
  if (cover === 'ThreeQuarters') return { acBonus: 5, dexSaveBonus: 5, directTargetAllowed: true };
  if (cover === 'Total') return { acBonus: 0, dexSaveBonus: 0, directTargetAllowed: false };
  return { acBonus: 0, dexSaveBonus: 0, directTargetAllowed: true };
}

export function getFallingDamageDiceCount2024(feetFallen: number): number {
  if (feetFallen < 10) return 0;
  return Math.min(20, Math.floor(feetFallen / 10)); // 1d6 per 10 ft, max 20d6
}

/**
 * 8. PHB 2024 Underwater Combat & Suffocation (Exhaustion-based, death at 6).
 */
export function resolveUnderwaterAttack2024(inp: UnderwaterAttackInput): UnderwaterAttackOutcome {
  if (inp.isRanged) {
    if (inp.isLongRange) return { autoMiss: true, hasDisadvantage: true };
    return { autoMiss: false, hasDisadvantage: true };
  }
  // Melee underwater: no disadvantage if Piercing OR creature has Swim Speed
  const noDisadv = inp.hasSwimSpeed || inp.damageType === 'Piercing';
  return { autoMiss: false, hasDisadvantage: !noDisadv };
}

export function resolveSuffocationTick2024(currentExhaustion: number): {
  newExhaustion: number;
  d20Penalty: number;
  speedPenaltyFeet: number;
  dead: boolean;
} {
  const newExhaustion = Math.min(6, currentExhaustion + 1);
  return {
    newExhaustion,
    d20Penalty: -2 * newExhaustion,
    speedPenaltyFeet: -5 * newExhaustion,
    dead: newExhaustion >= 6,
  };
}

/**
 * 9. PHB 2024 Multiclassing Spell Slot Calculator & Extra Attack Non-Stacking.
 */
export function computeMulticlass2024(inp: MulticlassInput): MulticlassOutcome {
  const ecl = Math.min(
    20,
    Math.max(0, inp.fullCasterLevels + Math.ceil(inp.halfCasterLevels / 2) + Math.floor(inp.thirdCasterLevels / 3))
  );
  const spellSlots = [...MULTICLASS_SLOTS_2024[ecl]];
  // Extra Attack from multiple classes does NOT stack (Fighter's own 3rd/4th attack is class-internal)
  const effectiveExtraAttacks = inp.extraAttackSources > 0 ? 1 : 0;
  return { effectiveCasterLevel: ecl, spellSlots, effectiveExtraAttacks };
}

/**
 * 10. DMG 2024 Magic Item Last-Charge Destruction Check (roll d20 when charges hit 0; 1 = destroyed).
 */
export function resolveMagicItemLastCharge2024(
  remainingCharges: number,
  d20Roll: number
): { checkRequired: boolean; itemDestroyed: boolean } {
  if (remainingCharges > 0) return { checkRequired: false, itemDestroyed: false };
  return { checkRequired: true, itemDestroyed: d20Roll === 1 };
}
