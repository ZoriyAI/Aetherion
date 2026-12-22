import { cryptoRng, POLYHEDRAL_SIDES, rollPolyhedral } from './dice.ts';
import type { PolyhedralSides } from './dice.ts';
import type { RNG } from './index.ts';

/** Exact author calibration: v8_authentic_dnd2024_sim.py, not a replacement CR formula. */
export type EncounterDifficulty = 'low' | 'moderate' | 'high' | 'boss';
export type DamageDice = [count: number, sides: PolyhedralSides, flat: number];
export interface PartyGear { uncommon_items: number; rare_items: number; wand_items: number; aura_items: number }
export interface EncounterEnemy {
 name: 'Standard' | 'Elite' | 'Minion' | 'Boss';
 role: 'Standard' | 'Elite' | 'Minion' | 'Boss';
 max_hp: number; hp: number; ac: number; dex_mod: number; atk_bonus: number; dmg_dice: DamageDice;
 phase2_triggered: boolean; legendary_actions: number; recharge_ready: boolean;
}
export interface EncounterThresholds {
 avgGear: number; gearMultiplier: number; freshnessMultiplier: number; freshDprMultiplier: number;
 baseAC: number; baseAttack: number; tier2Dpr: number; heroRefDpr: number; partyHpSynergy: number;
 partyRefDpr: number; heroRefHp: number; partyDprScale: number; hpBudget: number; dprBudget: number;
}

function integer(value: number, min: number, label: string): void {
 if (!Number.isSafeInteger(value) || value < min) throw new RangeError(`${label}: требуется целое число от ${min}`);
}

/** Python round(): halfway values round to the even integer, including negatives. */
function pythonRound(value: number): number {
 const lower = Math.floor(value), fraction = value - lower;
 return fraction === 0.5 ? (lower % 2 === 0 ? lower : lower + 1) : Math.round(value);
}

export function dprToDice(targetDpr: number): DamageDice {
 if (!Number.isFinite(targetDpr) || targetDpr < 0 || targetDpr > Number.MAX_SAFE_INTEGER) throw new RangeError('Некорректный бюджет урона');
 if (targetDpr <= 6) return [1, 6, Math.max(1, pythonRound(targetDpr - 3.5))];
 const count = Math.max(1, Math.floor(targetDpr / 6.5));
 return [count, 8, Math.max(1, pythonRound(targetDpr - count * 4.5))];
}

/** Real server polyhedra; injected RNG uses the engine's inclusive min/max contract. */
export function rollDamageAuthentic(diceCount: number, dieSides: PolyhedralSides, flatMod: number, isCrit: boolean, rng: RNG = cryptoRng): number {
 integer(diceCount, 0, 'Число костей');
 if (!POLYHEDRAL_SIDES.includes(dieSides)) throw new RangeError('Недопустимый полиэдральный кубик');
 if (!Number.isSafeInteger(flatMod) || typeof isCrit !== 'boolean') throw new RangeError('Некорректный модификатор или признак крита');
 const totalDice = diceCount * (isCrit ? 2 : 1);
 if (totalDice > 1000 || !Number.isSafeInteger(Math.abs(flatMod) + totalDice * dieSides)) throw new RangeError('Превышен точный диапазон броска');
 let damage = flatMod;
 for (let index = 0; index < totalDice; index++) damage += rollPolyhedral(dieSides, rng);
 return Math.max(1, damage);
}

export function encounterThresholds(level: number, partySize: number, difficulty: EncounterDifficulty, encountersSinceLR: number, partyGear: readonly PartyGear[]): EncounterThresholds {
 integer(level, 1, 'Уровень'); integer(partySize, 1, 'Размер группы'); integer(encountersSinceLR, 0, 'Бои после отдыха');
 if (level > 20 || !['low', 'moderate', 'high', 'boss'].includes(difficulty)) throw new RangeError('Некорректный уровень или сложность');
 if (!Array.isArray(partyGear) || partyGear.length !== partySize) throw new RangeError('Нужно снаряжение каждого участника группы');
 let gearTotal = 0;
 for (const gear of partyGear) {
  if (!gear) throw new RangeError('Не указано снаряжение участника');
  for (const count of [gear.uncommon_items, gear.rare_items, gear.wand_items, gear.aura_items]) integer(count, 0, 'Число предметов');
  gearTotal += gear.uncommon_items * 0.05 + gear.rare_items * 0.11 + gear.wand_items * 0.06 + gear.aura_items * 0.08;
 }
 const avgGear = gearTotal / partyGear.length;
 const gearMultiplier = Math.min(1.48, 1 + avgGear);
 const freshnessMultiplier = difficulty === 'high' ? (encountersSinceLR === 0 ? 1.12 : encountersSinceLR === 1 ? 1.04 : 0.94)
  : difficulty === 'boss' ? (encountersSinceLR === 0 ? 1.12 : 0.98) : 1;
 const baseAC = 12 + Math.floor(level / 3), baseAttack = 3 + Math.floor(level / 2) + (level >= 5 ? 1 : 0);
 const tier2Dpr = level === 5 ? 7.5 : level >= 6 ? 1.5 : 0;
 const heroRefDpr = (6.5 + 2.1 * level + tier2Dpr) * gearMultiplier;
 const partyHpSynergy = 1 + 0.05 * (partySize - 1);
 const partyRefDpr = heroRefDpr * partySize * partyHpSynergy;
 const heroRefHp = (10.5 + 6.35 * level) * (1 + (gearMultiplier - 1) * 0.25);
 const partyDprScale = 1 + (partySize === 2 ? 0.58 : 0.65 * (partySize - 1));
 const freshDprMultiplier = 1 + (freshnessMultiplier - 1) * 0.5;
 const hpBudget = Math.trunc(partyRefDpr * (difficulty === 'low' ? 1.75 : difficulty === 'moderate' ? 2.35 : difficulty === 'high' ? 2.88 : 2.85) * (difficulty === 'high' || difficulty === 'boss' ? freshnessMultiplier : 1));
 const dprBudget = heroRefHp * (difficulty === 'low' ? 0.30 : difficulty === 'moderate' ? 0.36 : difficulty === 'high' ? 0.46 : 0.35) * partyDprScale * (difficulty === 'high' || difficulty === 'boss' ? freshDprMultiplier : 1);
 return { avgGear, gearMultiplier, freshnessMultiplier, freshDprMultiplier, baseAC, baseAttack, tier2Dpr, heroRefDpr, partyHpSynergy, partyRefDpr, heroRefHp, partyDprScale, hpBudget, dprBudget };
}

function enemy(role: EncounterEnemy['role'], hp: number, ac: number, dex: number, attack: number, dice: DamageDice): EncounterEnemy {
 return { name: role, role, max_hp: hp, hp, ac, dex_mod: dex, atk_bonus: attack, dmg_dice: dice,
  phase2_triggered: false, legendary_actions: role === 'Boss' ? 1 : 0, recharge_ready: true };
}

/** Output deliberately retains Python dataclass field names for exact cross-runtime comparison. */
export function spawnEncounter(level: number, partySize: number, difficulty: EncounterDifficulty, encountersSinceLR: number, partyGear: readonly PartyGear[]): EncounterEnemy[] {
 const { hpBudget: hp, dprBudget: dpr, baseAC: ac, baseAttack: attack } = encounterThresholds(level, partySize, difficulty, encountersSinceLR, partyGear);
 if (difficulty === 'low') return [enemy('Standard', hp, ac, 1, attack, dprToDice(dpr))];
 if (difficulty === 'moderate') return [enemy('Standard', hp, ac + 1, 2, attack + 1, dprToDice(dpr))];
 if (difficulty === 'high') {
  if (level >= 2) return [enemy('Elite', Math.trunc(hp * 0.75), ac + 1, 2, attack + 1, dprToDice(dpr * 0.72)),
   enemy('Minion', Math.max(6, Math.trunc(hp * 0.25)), ac - 1, 1, attack, dprToDice(dpr * 0.28))];
  return [enemy('Elite', hp, ac + 1, 2, attack + 1, dprToDice(dpr))];
 }
 if (level >= 2) return [enemy('Boss', Math.trunc(hp * 0.80), ac + 1, 2, attack + 1, dprToDice(dpr * 0.62)),
  enemy('Minion', Math.max(8, Math.trunc(hp * 0.20)), ac - 1, 1, attack, dprToDice(dpr * 0.20))];
 return [enemy('Boss', hp, ac + 1, 2, attack + 1, dprToDice(dpr * 0.78))];
}

/** Lair damage/DC/targets from the author simulator. Window admission belongs to SuddenEventsEngine. */
export function lairComponent(level: number, partySize: number) {
 integer(level, 1, 'Уровень'); integer(partySize, 1, 'Размер группы');
 if (level > 20) throw new RangeError('Уровень выше 20');
 const dice: DamageDice = level >= 5 ? [2, 8, 3] : [1, 6, Math.max(1, level - 1)];
 return { initiative: 20 as const, losesTies: true as const, targetCount: partySize === 1 ? 0 : partySize === 2 ? 1 : 2,
  saveAbility: 'dex' as const, saveDC: 13 + Math.floor(level / 3), saveForHalf: true as const, dice };
}

/** Component only: end-of-other-turn admission and per-cycle spending belong to SuddenEventsEngine. */
export function legendaryComponent(source: Pick<EncounterEnemy, 'dmg_dice' | 'legendary_actions'>) {
 integer(source.legendary_actions, 0, 'Легендарные действия');
 if (!Number.isSafeInteger(source.dmg_dice[2])) throw new RangeError('Некорректный модификатор урона');
 const dice: DamageDice = [1, 6, Math.floor(source.dmg_dice[2] / 2)];
 return { actions: source.legendary_actions, dice };
}

export function bossPhaseThreshold(maxHP: number): number { integer(maxHP, 1, 'Максимум HP'); return Math.trunc(maxHP * 0.5); }

/** Author's first-crossing phase gate; the excess hit is absorbed exactly once. */
export function applyBossPhaseGate(source: Pick<EncounterEnemy, 'role' | 'max_hp' | 'hp' | 'phase2_triggered'>, damage: number) {
 integer(source.max_hp, 1, 'Максимум HP'); integer(source.hp, 0, 'Текущие HP'); integer(damage, 0, 'Урон');
 if (source.hp > source.max_hp) throw new RangeError('HP выше максимума');
 const triggered = source.role === 'Boss' && !source.phase2_triggered && source.hp > source.max_hp * 0.5 && source.hp - damage <= source.max_hp * 0.5;
 return { hp: triggered ? bossPhaseThreshold(source.max_hp) : source.hp - damage, phase2_triggered: source.phase2_triggered || triggered, triggered };
}
