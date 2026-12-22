import { randomInt } from 'node:crypto';
import { ABILITIES } from './index.ts';
import type { Ability, RNG } from './index.ts';

/** RL-01 / RL-03; v8 docs00/docs15. RNG bounds use the existing inclusive contract. */
export const POLYHEDRAL_SIDES = Object.freeze([4, 6, 8, 10, 12, 20, 100] as const);
export type PolyhedralSides = typeof POLYHEDRAL_SIDES[number];
export type DiceTerm = Readonly<{ count: number; sides: PolyhedralSides; keepHighest: number | null; keepLowest: number | null }>;
export type DiceExpression = Readonly<{ terms: readonly DiceTerm[]; modifier: number }>;
export type DiceGroup = Readonly<{ term: DiceTerm; rolls: readonly number[]; kept: readonly number[]; total: number }>;
export type DiceRoll = Readonly<{ expression: DiceExpression; groups: readonly DiceGroup[]; modifier: number; total: number; critical: boolean }>;
export type AbilityScores = Record<Ability, number>;
export const STANDARD_ARRAY = Object.freeze([15, 14, 13, 12, 10, 8] as const);
export const POINT_BUY_BUDGET = 27;
export const POINT_BUY_COSTS = Object.freeze({ 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 });

function integer(value: number, min: number, max: number, label: string): number {
 if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(`${label}: требуется целое число ${min}..${max}`);
 return value;
}

/** Matches rules-engine's existing per-call dice count bound. This is an input bound, not a D&D rule. */
const MAX_DICE = 1000;
export const cryptoRng: RNG = (min, max) => {
 integer(min, 1, 100, 'Минимум кубика'); integer(max, min, 100, 'Максимум кубика');
 return randomInt(min, max + 1);
};

export function rollPolyhedral(sides: PolyhedralSides, rng: RNG = cryptoRng): number {
 if (!POLYHEDRAL_SIDES.includes(sides)) throw new RangeError('Недопустимый полиэдральный кубик');
 return integer(rng(1, sides), 1, sides, 'Результат кубика');
}

function validateExpression(expression: DiceExpression): DiceExpression {
 if (!expression || !Array.isArray(expression.terms) || !expression.terms.length) throw new TypeError('Выражение должно содержать кости');
 integer(expression.modifier, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'Модификатор');
 let count = 0;
 const terms = expression.terms.map(term => {
  if (!term || !POLYHEDRAL_SIDES.includes(term.sides)) throw new RangeError('Недопустимый полиэдральный кубик');
  integer(term.count, 1, MAX_DICE, 'Число костей'); count += term.count;
  if (term.keepHighest !== null) integer(term.keepHighest, 1, term.count, 'Число старших костей');
  if (term.keepLowest !== null) integer(term.keepLowest, 1, term.count, 'Число младших костей');
  if (term.keepHighest !== null && term.keepLowest !== null) throw new RangeError('Выберите один способ отбора костей');
  return Object.freeze({ count: term.count, sides: term.sides, keepHighest: term.keepHighest, keepLowest: term.keepLowest });
 });
 integer(count, 1, MAX_DICE, 'Общее число костей');
 const maximum = terms.reduce((sum, term) => sum + term.count * term.sides, 0);
 if (!Number.isSafeInteger(Math.abs(expression.modifier) + maximum)) throw new RangeError('Итог выходит за точный целочисленный диапазон');
 return Object.freeze({ terms: Object.freeze(terms), modifier: expression.modifier });
}

/** Grammar: positive dice terms joined by +, optional final signed integer; kh/kl select dice. No executable expressions. */
export function parseDiceNotation(notation: string): DiceExpression {
 if (typeof notation !== 'string') throw new TypeError('Нотация костей должна быть строкой');
 const text = notation.trim();
 const terms: DiceTerm[] = [];
 let rest = text, modifier = 0;
 while (rest) {
  const match = /^(\d*)d(\d+)(?:(kh|kl)(\d+))?/i.exec(rest);
  if (!match) throw new SyntaxError('Неверная нотация костей');
  terms.push({ count: match[1] === '' ? 1 : Number(match[1]), sides: Number(match[2]) as PolyhedralSides,
   keepHighest: match[3]?.toLowerCase() === 'kh' ? Number(match[4]) : null,
   keepLowest: match[3]?.toLowerCase() === 'kl' ? Number(match[4]) : null });
  rest = rest.slice(match[0].length).trimStart();
  if (!rest) break;
  const flat = /^([+-])\s*(\d+)\s*$/.exec(rest);
  if (flat) { modifier = (flat[1] === '-' ? -1 : 1) * Number(flat[2]); rest = ''; break; }
  if (!rest.startsWith('+')) throw new SyntaxError('Ожидалась следующая кость или плоский модификатор');
  rest = rest.slice(1).trimStart();
  if (!rest) throw new SyntaxError('Отсутствует кость после +');
 }
 return validateExpression({ terms, modifier });
}

export function rollDiceNotation(notation: string | DiceExpression, options: { rng?: RNG; critical?: boolean } = {}): DiceRoll {
 const expression = typeof notation === 'string' ? parseDiceNotation(notation) : validateExpression(notation);
 if (options.critical !== undefined && typeof options.critical !== 'boolean') throw new TypeError('Признак крита должен быть логическим');
 const critical = options.critical ?? false, rng = options.rng ?? cryptoRng;
 if (critical && expression.terms.some(term => term.keepHighest !== null || term.keepLowest !== null)) throw new RangeError('Крит применяется к костям урона без отбора kh/kl');
 integer(expression.terms.reduce((n, term) => n + term.count * (critical ? 2 : 1), 0), 1, MAX_DICE, 'Число бросаемых костей');
 const maximum = expression.terms.reduce((n, term) => n + term.count * term.sides * (critical ? 2 : 1), 0);
 if (!Number.isSafeInteger(Math.abs(expression.modifier) + maximum)) throw new RangeError('Итог выходит за точный целочисленный диапазон');
 const groups = expression.terms.map(term => {
  const rolls = Array.from({ length: term.count * (critical ? 2 : 1) }, () => rollPolyhedral(term.sides, rng));
  const kept = term.keepHighest !== null ? [...rolls].sort((a,b) => b-a).slice(0, term.keepHighest)
   : term.keepLowest !== null ? [...rolls].sort((a,b) => a-b).slice(0, term.keepLowest) : [...rolls];
  return Object.freeze({ term, rolls: Object.freeze(rolls), kept: Object.freeze(kept), total: kept.reduce((n, value) => n + value, 0) });
 });
 return Object.freeze({ expression, groups: Object.freeze(groups), modifier: expression.modifier,
  total: groups.reduce((n, group) => n + group.total, expression.modifier), critical });
}

function validateScores(scores: AbilityScores, min: number, max: number): AbilityScores {
 if (!scores || typeof scores !== 'object' || Array.isArray(scores) || Object.keys(scores).length !== ABILITIES.length || ABILITIES.some(ability => !Object.hasOwn(scores, ability))) throw new TypeError('Нужны ровно шесть характеристик str/dex/con/int/wis/cha');
 return Object.fromEntries(ABILITIES.map(ability => [ability, integer(scores[ability], min, max, ability)])) as AbilityScores;
}

/** Assign descending generated scores to an explicit ability priority; each ability occurs once. */
export function assignStandardArray(order: readonly Ability[]): AbilityScores {
 if (!Array.isArray(order) || order.length !== ABILITIES.length || new Set(order).size !== ABILITIES.length || order.some(ability => !ABILITIES.includes(ability))) throw new RangeError('Порядок должен содержать все шесть характеристик ровно один раз');
 return Object.fromEntries(order.map((ability, index) => [ability, STANDARD_ARRAY[index]])) as AbilityScores;
}

export function validateStandardArray(scores: AbilityScores): AbilityScores {
 const result = validateScores(scores, 8, 15);
 if (Object.values(result).sort((a,b) => b-a).some((value, index) => value !== STANDARD_ARRAY[index])) throw new RangeError('Характеристики должны быть перестановкой стандартного массива');
 return result;
}

/** Costs refer to base scores, before background adjustments: PHB 2024 character creation. */
export function pointBuyCost(scores: AbilityScores): number {
 const result = validateScores(scores, 8, 15);
 return Object.values(result).reduce((sum, score) => sum + POINT_BUY_COSTS[score as keyof typeof POINT_BUY_COSTS], 0);
}

export function validatePointBuy(scores: AbilityScores): AbilityScores {
 if (pointBuyCost(scores) > POINT_BUY_BUDGET) throw new RangeError('Превышен бюджет 27 очков');
 return validateScores(scores, 8, 15);
}

export function rollAbilityScores(rng: RNG = cryptoRng): { scores: number[]; rolls: DiceRoll[] } {
 const rolls = Array.from({ length: ABILITIES.length }, () => rollDiceNotation('4d6kh3', { rng }));
 return { scores: rolls.map(roll => roll.total), rolls };
}
