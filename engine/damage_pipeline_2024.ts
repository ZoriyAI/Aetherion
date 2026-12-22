/**
 * AETHERION: Voice of Worlds — Canonical D&D 2024 Damage Pipeline (PHB 2024 Chapter 1)
 * Verified Order of Application:
 *   1. Damage Threshold (Objects)
 *   2. Immunity (0)
 *   3. Flat Reductions & Save-for-Half / Evasion
 *   4. Resistance (Math.floor(dmg / 2)) — ALWAYS BEFORE Vulnerability!
 *   5. Vulnerability (dmg * 2)
 */

export interface DamagePipelineInput {
  rawDamage: number;
  damageThreshold?: number;
  immune?: boolean;
  flatReduction?: number;
  saveForHalfSucceeded?: boolean;
  evasion?: boolean;
  resistant?: boolean;
  vulnerable?: boolean;
}

export function resolveFinalDamage2024(input: DamagePipelineInput): number {
  let dmg = Math.max(0, Math.floor(input.rawDamage));

  if (input.damageThreshold && input.damageThreshold > 0 && dmg < input.damageThreshold) {
    return 0;
  }
  if (input.immune) return 0;

  if (input.flatReduction && input.flatReduction > 0) {
    dmg = Math.max(0, dmg - input.flatReduction);
  }
  if (input.saveForHalfSucceeded) {
    dmg = input.evasion ? 0 : Math.floor(dmg / 2);
  } else if (input.evasion) {
    dmg = Math.floor(dmg / 2);
  }

  // PHB 2024 Chapter 1: Resistance SECOND (round down), Vulnerability THIRD (x2)
  if (input.resistant) dmg = Math.floor(dmg / 2);
  if (input.vulnerable) dmg = dmg * 2;

  return dmg;
}

export function getConcentrationDC2024(finalDamage: number): number | null {
  if (finalDamage <= 0) return null;
  return Math.min(30, Math.max(10, Math.floor(finalDamage / 2)));
}
