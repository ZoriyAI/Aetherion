// AETHERION: Voice of Worlds — PHB/DMG 2024 Complete World Physics, Vision, Weather & Hazards Engine (v14.0)
// Executed on Node.js server; bit-for-bit verified against Python CI.

export type LightLevel = 'Bright' | 'Dim' | 'Darkness';
export type SenseType = 'Normal' | 'Darkvision' | 'Blindsight' | 'Truesight';
export type CreatureSize = 'Tiny' | 'Small' | 'Medium' | 'Large' | 'Huge' | 'Gargantuan';
export type MagicZoneType = 'Normal' | 'DeadMagic' | 'WildMagic';

export interface JumpResult {
  longJumpFeet: number;
  highJumpFeet: number;
}

export interface LiftCapacityResult {
  carryLb: number;
  pushDragLiftLb: number;
  speedCappedTo5Ft: boolean;
}

export interface HideResult {
  allowed: boolean;
  succeeded: boolean;
  gainedInvisible: boolean;
  searchDcToFind: number;
}

export interface VisionResult {
  effectiveLight: LightLevel;
  canSeeTarget: boolean;
  perceptionDisadvantage: boolean;
}

export interface WeatherHazardResult {
  autoSucceed: boolean;
  saveDc: number;
  hasDisadvantage: boolean;
  failed: boolean;
  exhaustionGained: number;
}

export interface WindAndRainResult {
  rangedWeaponDisadv: boolean;
  openFlamesExtinguished: boolean;
  flyerMustLandOrFall: boolean;
  perceptionDisadv: boolean;
}

export interface MagicZoneOutcome {
  spellSuppressed: boolean;
  wildMagicSurgeTriggered: boolean;
}

export interface TrapSeveritySpec {
  nuisanceAvg: number;
  nuisanceDice: string;
  deadlyAvg: number;
  deadlyDice: string;
}

/**
 * 1. PHB 2024 Long Jump & High Jump Physics.
 */
export function computeJumpDistances2024(strScore: number, strMod: number, hasTenFootRunUp: boolean): JumpResult {
  const longBase = Math.max(0, strScore);
  const highBase = Math.max(0, 3 + strMod);
  return {
    longJumpFeet: hasTenFootRunUp ? longBase : Math.floor(longBase / 2),
    highJumpFeet: hasTenFootRunUp ? highBase : Math.floor(highBase / 2),
  };
}

/**
 * 2. PHB 2024 Carry & Push/Drag/Lift with Size Multipliers.
 */
export function computeLiftCapacity2024(strScore: number, size: CreatureSize, currentLoadLb: number): LiftCapacityResult {
  const multMap: Record<CreatureSize, number> = {
    Tiny: 0.5, Small: 1, Medium: 1, Large: 2, Huge: 4, Gargantuan: 8,
  };
  const m = multMap[size];
  const carryLb = Math.floor(strScore * 15 * m);
  const pushDragLiftLb = Math.floor(strScore * 30 * m);
  return {
    carryLb,
    pushDragLiftLb,
    speedCappedTo5Ft: currentLoadLb > carryLb && currentLoadLb <= pushDragLiftLb,
  };
}

/**
 * 3. PHB 2024 Hide Action: requires Heavy Obscurement or 3/4 or Total Cover + DC 15 DEX (Stealth) -> Invisible.
 */
export function resolveHideAction2024(
  hasCoverOrHeavyObscurement: boolean,
  stealthRollTotal: number
): HideResult {
  if (!hasCoverOrHeavyObscurement) {
    return { allowed: false, succeeded: false, gainedInvisible: false, searchDcToFind: 0 };
  }
  const succeeded = stealthRollTotal >= 15;
  return {
    allowed: true,
    succeeded,
    gainedInvisible: succeeded,
    searchDcToFind: succeeded ? stealthRollTotal : 0,
  };
}

/**
 * 4. PHB 2024 Light & Senses Visibility Resolver (Bright / Dim / Darkness + Darkvision / Blindsight / Truesight).
 */
export function resolveVision2024(
  ambientLight: LightLevel,
  sense: SenseType,
  withinSenseRange: boolean,
  targetBehindTotalCover: boolean,
  targetInvisible: boolean
): VisionResult {
  if (targetBehindTotalCover) {
    return { effectiveLight: ambientLight, canSeeTarget: false, perceptionDisadvantage: true };
  }
  if ((sense === 'Blindsight' || sense === 'Truesight') && withinSenseRange) {
    return { effectiveLight: 'Bright', canSeeTarget: true, perceptionDisadvantage: false };
  }
  if (targetInvisible) {
    return { effectiveLight: ambientLight, canSeeTarget: false, perceptionDisadvantage: true };
  }
  let eff: LightLevel = ambientLight;
  if (sense === 'Darkvision' && withinSenseRange) {
    if (ambientLight === 'Dim') eff = 'Bright';
    else if (ambientLight === 'Darkness') eff = 'Dim';
  }
  if (eff === 'Darkness') {
    return { effectiveLight: 'Darkness', canSeeTarget: false, perceptionDisadvantage: true };
  }
  return {
    effectiveLight: eff,
    canSeeTarget: true,
    perceptionDisadvantage: eff === 'Dim',
  };
}

/**
 * 5. PHB 2024 Falling into Water (Reaction DC 15 Athletics/Acrobatics halves damage) & Flying/Hover Drop.
 */
export function resolveWaterFallDamage2024(rawFallDamage: number, usedReaction: boolean, diveCheckTotal: number): number {
  if (usedReaction && diveCheckTotal >= 15) {
    return Math.floor(rawFallDamage / 2);
  }
  return rawFallDamage;
}

export function doesFlyerFall2024(isProne: boolean, speedIsZero: boolean, hasHoverOrMagicFly: boolean): boolean {
  if (hasHoverOrMagicFly) return false;
  return isProne || speedIsZero;
}

/**
 * 6. DMG 2024 Extreme Heat (DC = 5 + hours - 1, Medium/Heavy armor Disadv) & Extreme Cold (DC 10).
 */
export function resolveExtremeTemperature2024(
  mode: 'Cold' | 'Heat',
  hourNumber: number,
  hasResistanceOrImmunity: boolean,
  wearingMediumOrHeavyArmor: boolean,
  conSaveRoll: number
): WeatherHazardResult {
  if (hasResistanceOrImmunity) {
    return { autoSucceed: true, saveDc: 0, hasDisadvantage: false, failed: false, exhaustionGained: 0 };
  }
  const saveDc = mode === 'Cold' ? 10 : (5 + Math.max(0, hourNumber - 1));
  const hasDisadvantage = mode === 'Heat' && wearingMediumOrHeavyArmor;
  const failed = conSaveRoll < saveDc;
  return { autoSucceed: false, saveDc, hasDisadvantage, failed, exhaustionGained: failed ? 1 : 0 };
}

/**
 * 7. DMG 2024 Thin Ice Weight Collapse & Frigid Water Safe Minutes (= CON score).
 */
export function resolveThinIce2024(totalWeightOnSquareLb: number, iceToleranceLb: number): boolean {
  return totalWeightOnSquareLb > iceToleranceLb; // true = ice breaks -> plunge into Frigid Water
}

export function isFrigidWaterSafe2024(conScore: number, minutesImmersed: number, hasColdResOrImm: boolean): boolean {
  if (hasColdResOrImm) return true;
  return minutesImmersed <= conScore;
}

/**
 * 8. DMG 2024 Strong Wind & Heavy Precipitation Physics.
 */
export function resolveWindAndRain2024(strongWind: boolean, heavyPrecipitation: boolean): WindAndRainResult {
  return {
    rangedWeaponDisadv: strongWind,
    openFlamesExtinguished: strongWind || heavyPrecipitation,
    flyerMustLandOrFall: strongWind,
    perceptionDisadv: heavyPrecipitation,
  };
}

/**
 * 9. DMG 2024 Dead Magic Zone & Wild Magic Zone (d20 = 20 triggers Wild Magic Surge).
 */
export function resolveMagicZone2024(zone: MagicZoneType, expendedSpellSlot: boolean, d20Roll: number): MagicZoneOutcome {
  if (zone === 'DeadMagic') {
    return { spellSuppressed: true, wildMagicSurgeTriggered: false };
  }
  if (zone === 'WildMagic' && expendedSpellSlot && d20Roll === 20) {
    return { spellSuppressed: false, wildMagicSurgeTriggered: true };
  }
  return { spellSuppressed: false, wildMagicSurgeTriggered: false };
}

/**
 * 10. DMG 2024 Trap / Improvised Hazard Severity by Character Level Tier + Movement Cost Physics.
 */
export function getTrapSeverityByLevel2024(level: number): TrapSeveritySpec {
  if (level <= 4) return { nuisanceAvg: 5, nuisanceDice: '1d10', deadlyAvg: 11, deadlyDice: '2d10' };
  if (level <= 10) return { nuisanceAvg: 11, nuisanceDice: '2d10', deadlyAvg: 22, deadlyDice: '4d10' };
  if (level <= 16) return { nuisanceAvg: 22, nuisanceDice: '4d10', deadlyAvg: 55, deadlyDice: '10d10' };
  return { nuisanceAvg: 55, nuisanceDice: '10d10', deadlyAvg: 99, deadlyDice: '18d10' };
}

export function computeMovementCostFeet2024(
  distanceFeet: number,
  difficultTerrain: boolean,
  climbingOrSwimmingWithoutSpeed: boolean,
  squeezing: boolean
): number {
  let extraPerFoot = 0;
  if (difficultTerrain) extraPerFoot += 1;
  if (climbingOrSwimmingWithoutSpeed) extraPerFoot += 1;
  if (squeezing) extraPerFoot += 1;
  return distanceFeet * (1 + extraPerFoot);
}
