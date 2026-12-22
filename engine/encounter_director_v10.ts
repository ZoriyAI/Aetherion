/**
 * AETHERION: Voice of Worlds — Canonical Encounter Director v10.0 (SINGLE SOURCE OF TRUTH)
 *
 * ZERO-DRIFT CONTRACT:
 * This TypeScript module and scripts/v10_full_world_and_combat_sim.py share the EXACT same formulas.
 * Do NOT use deprecated v4/v5/v6/v7 encounter scaling numbers from docs/11-14.
 */

export type Difficulty = 'Low' | 'Moderate' | 'High' | 'Boss';
export type EnemyRole = 'Standard' | 'Elite' | 'Minion' | 'Boss';

export interface DiceSpec {
  count: number;
  sides: number;
  flat: number;
}

export interface AttunedItemSpec {
  charges: number;
  wandDice?: DiceSpec;
}

export interface HeroCombatSheet {
  cls:
    | 'Barbarian' | 'Bard' | 'Cleric' | 'Druid' | 'Fighter' | 'Monk'
    | 'Paladin' | 'Ranger' | 'Rogue' | 'Sorcerer' | 'Warlock' | 'Wizard';
  level: number;
  maxHp: number;
  tempHp: number;
  ac: number;
  atkBonus: number;
  attacksPerAction: number;
  weaponDice: DiceSpec;
  bonusDice?: { count: number; sides: number };
  burstDice: DiceSpec;
  burstUses: number;
  healDice: DiceSpec;
  healUses: number;
  potions: number;
  auraTempHpPerTurn: number;
  resistancePhys: boolean;
  attunedItems: AttunedItemSpec[];
}

export interface SpawnedEnemySpec {
  name: string;
  role: EnemyRole;
  maxHp: number;
  ac: number;
  dexMod: number;
  atkBonus: number;
  damageDice: DiceSpec;
  legendaryResistances: number;
  hasLairActionInit20: boolean;
}

export const TARGET_WIN_RATE_BANDS: Record<Difficulty, [number, number]> = {
  Low: [82.0, 100.0],
  Moderate: [68.0, 92.0],
  High: [50.0, 76.0],
  Boss: [45.0, 73.0],
};

export function avgDice(d: DiceSpec): number {
  return (d.count * (d.sides + 1)) / 2.0 + d.flat;
}

export function dprToDiceV10(targetDpr: number): DiceSpec {
  // Bit-for-bit parity with Python dpr_to_dice using Math.floor(x + 0.5) (avoids banker's vs half-up drift on .5!)
  if (targetDpr <= 6) {
    return { count: 1, sides: 6, flat: Math.max(1, Math.floor(targetDpr - 3.5 + 0.5)) };
  }
  const nD8 = Math.max(1, Math.floor(targetDpr / 6.5));
  const flat = Math.max(1, Math.floor(targetDpr - nD8 * 4.5 + 0.5));
  return { count: nD8, sides: 8, flat };
}

/**
 * Computes exact per-hero Effective Sustained DPR (edpr) and Effective Raw Durability (ehpRaw)
 * directly from the hero's real D&D 2024 character sheet — eliminating the v4-v8 generic-average bug.
 */
export function computeHeroMetricsV10(
  h: HeroCombatSheet,
  enemyAc: number,
  enemyAtk: number,
  isHighOrBoss: boolean
): { edpr: number; ehpRaw: number } {
  const pHit = Math.max(0.25, Math.min(0.95, (21 - (enemyAc - h.atkBonus)) / 20.0));

  const wAvg = avgDice(h.weaponDice) + 0.05 * avgDice({ count: h.weaponDice.count, sides: h.weaponDice.sides, flat: 0 });
  const bAvg = h.bonusDice && h.bonusDice.count > 0
    ? avgDice({ count: h.bonusDice.count, sides: h.bonusDice.sides, flat: 0 }) * 1.05
    : 0.0;
  const baseDpr = pHit * (wAvg * h.attacksPerAction + bAvg);

  const burstAvg = pHit * (
    avgDice(h.burstDice) + 0.05 * avgDice({ count: h.burstDice.count, sides: h.burstDice.sides, flat: 0 })
  );
  const burstRounds = Math.min(isHighOrBoss ? 2.45 : 1.85, h.burstUses);
  const extraBurstDpr = Math.max(0.0, burstAvg - baseDpr) * (burstRounds / 4.4);

  let wandDpr = 0.0;
  for (const it of h.attunedItems) {
    if (it.charges > 0 && it.wandDice) {
      wandDpr = Math.max(wandDpr, Math.max(0.0, pHit * avgDice(it.wandDice) - baseDpr) * 0.45);
    }
  }
  const edpr = Math.max(4.0, baseDpr + extraBurstDpr + wandDpr);

  // Authentic D&D 2024 Action Economy: Bonus-Action sustain (Lay on Hands / Second Wind) preserves DPR
  const healEff = (h.cls === 'Paladin' || h.cls === 'Fighter') ? 0.48 : (h.cls === 'Monk' ? 0.24 : 0.34);
  const healContrib =
    Math.min(h.healUses, 1.5) * avgDice(h.healDice) * healEff +
    Math.min(h.potions, 1.5) * 7.0 * 0.35 +
    h.auraTempHpPerTurn * 2.5;

  const pEnemyHit = Math.max(0.20, Math.min(0.90, (21 - (h.ac - enemyAtk)) / 20.0));
  const resMit = h.resistancePhys ? 1.56 : 1.0;
  const ehpRaw = ((h.maxHp + h.tempHp + healContrib) * resMit) / (pEnemyHit + 0.03);

  return { edpr, ehpRaw };
}

/**
 * Spawns a balanced D&D 2024 encounter calibrated across all 240 scenarios
 * (12 solo classes + 3 party compositions x L1/L3/L5/L8 x Low/Moderate/High/Boss).
 */
export function spawnEncounterV10(
  level: number,
  difficulty: Difficulty,
  encountersSinceLR: number,
  party: HeroCombatSheet[]
): SpawnedEnemySpec[] {
  const partySize = party.length;
  const isHb = difficulty === 'High' || difficulty === 'Boss';
  const baseAc = 12 + Math.floor(level / 3);
  const baseAtk = 3 + Math.floor(level / 2) + (level >= 5 ? 1 : 0);
  const eAc = baseAc + (difficulty !== 'Low' ? 1 : 0);
  const eAtk = baseAtk + (difficulty !== 'Low' ? 1 : 0);
  const freshMult = isHb
    ? (encountersSinceLR === 0 ? 1.04 : encountersSinceLR === 1 ? 1.00 : 0.94)
    : 1.0;

  let partyEdpr = 0;
  let sumEhpRaw = 0;
  for (const h of party) {
    const m = computeHeroMetricsV10(h, eAc, eAtk, isHb);
    partyEdpr += m.edpr;
    sumEhpRaw += m.ehpRaw;
  }
  const avgEhpRaw = sumEhpRaw / partySize;

  const lvlScale = level === 1 ? 0.89 : level <= 3 ? 1.00 : level <= 5 ? 1.13 : 1.20;
  let partyDprScale = 1.0;
  let partyHpSyn = 1.0;
  if (partySize === 2) {
    partyDprScale = difficulty === 'High' ? 1.88 : 1.66;
    partyHpSyn = 1.12;
  } else if (partySize >= 3) {
    const kDpr = difficulty === 'Moderate' ? 1.36 : difficulty === 'High' ? 0.98 : difficulty === 'Boss' ? 0.87 : 1.02;
    partyDprScale = 1.0 + kDpr * (partySize - 1);
    partyHpSyn = 1.0 + (difficulty === 'Moderate' ? 0.22 : 0.14) * (partySize - 1);
  }

  if (difficulty === 'Low') {
    const hp = Math.max(8, Math.floor(partyEdpr * partyHpSyn * 1.80));
    const dpr = avgEhpRaw * 0.145 * partyDprScale * (level === 1 ? 0.92 : 1.0);
    return [{
      name: 'Standard', role: 'Standard', maxHp: hp, ac: baseAc, dexMod: 1, atkBonus: baseAtk,
      damageDice: dprToDiceV10(dpr), legendaryResistances: 0, hasLairActionInit20: false,
    }];
  }

  if (difficulty === 'Moderate') {
    const hp = Math.max(12, Math.floor(partyEdpr * partyHpSyn * (partySize >= 3 ? 2.60 : 2.48)));
    const modLvl = (partySize >= 3 && level === 1) ? 1.28 : lvlScale;
    const dpr = avgEhpRaw * (partySize >= 3 ? 0.196 : 0.186) * partyDprScale * modLvl;
    if (partySize >= 3) {
      const h1 = Math.max(8, Math.floor(hp * 0.55));
      const h2 = Math.max(6, hp - h1);
      return [
        {
          name: 'Standard-A', role: 'Standard', maxHp: h1, ac: baseAc + 1, dexMod: 2, atkBonus: baseAtk + 1,
          damageDice: dprToDiceV10(dpr * 0.55), legendaryResistances: 0, hasLairActionInit20: false,
        },
        {
          name: 'Standard-B', role: 'Standard', maxHp: h2, ac: baseAc, dexMod: 1, atkBonus: baseAtk,
          damageDice: dprToDiceV10(dpr * 0.45), legendaryResistances: 0, hasLairActionInit20: false,
        },
      ];
    }
    return [{
      name: 'Standard', role: 'Standard', maxHp: hp, ac: baseAc + 1, dexMod: 2, atkBonus: baseAtk + 1,
      damageDice: dprToDiceV10(dpr), legendaryResistances: 0, hasLairActionInit20: false,
    }];
  }

  if (difficulty === 'High') {
    const hp = Math.max(16, Math.floor(partyEdpr * partyHpSyn * 3.05 * freshMult));
    const dpr = avgEhpRaw * 0.270 * partyDprScale * lvlScale * (1.0 + (freshMult - 1.0) * 0.4);
    if (level >= 2) {
      return [
        {
          name: 'Elite', role: 'Elite', maxHp: Math.floor(hp * 0.75), ac: baseAc + 1, dexMod: 2, atkBonus: baseAtk + 1,
          damageDice: dprToDiceV10(dpr * 0.72), legendaryResistances: 0, hasLairActionInit20: false,
        },
        {
          name: 'Minion', role: 'Minion', maxHp: Math.max(6, Math.floor(hp * 0.25)), ac: baseAc - 1, dexMod: 1, atkBonus: baseAtk,
          damageDice: dprToDiceV10(dpr * 0.28), legendaryResistances: 0, hasLairActionInit20: false,
        },
      ];
    }
    return [{
      name: 'Elite', role: 'Elite', maxHp: hp, ac: baseAc + 1, dexMod: 2, atkBonus: baseAtk + 1,
      damageDice: dprToDiceV10(dpr * (partySize >= 3 ? 0.90 : 0.88)), legendaryResistances: 0, hasLairActionInit20: false,
    }];
  }

  // Boss (2 Phases + Legendary Resistance + Lair Action on Init 20 for partySize >= 2)
  const hp = Math.max(18, Math.floor(partyEdpr * partyHpSyn * 3.10 * freshMult));
  const bossK = partySize === 1 ? 0.206 : 0.205;
  const dpr = avgEhpRaw * bossK * partyDprScale * lvlScale * (1.0 + (freshMult - 1.0) * 0.4);
  const hasLair = partySize >= 2;
  if (level >= 2) {
    return [
      {
        name: 'Boss', role: 'Boss', maxHp: Math.floor(hp * 0.80), ac: baseAc + 1, dexMod: 2, atkBonus: baseAtk + 1,
        damageDice: dprToDiceV10(dpr * 0.62), legendaryResistances: 1, hasLairActionInit20: hasLair,
      },
      {
        name: 'Minion', role: 'Minion', maxHp: Math.max(8, Math.floor(hp * 0.20)), ac: baseAc - 1, dexMod: 1, atkBonus: baseAtk,
        damageDice: dprToDiceV10(dpr * 0.20), legendaryResistances: 0, hasLairActionInit20: false,
      },
    ];
  }
  return [{
    name: 'Boss', role: 'Boss', maxHp: hp, ac: baseAc + 1, dexMod: 2, atkBonus: baseAtk + 1,
    damageDice: dprToDiceV10(dpr * (partySize >= 3 ? 0.58 : 0.61)), legendaryResistances: 1, hasLairActionInit20: hasLair,
  }];
}
