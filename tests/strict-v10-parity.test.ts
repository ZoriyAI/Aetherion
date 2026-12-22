import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { avgDice, computeHeroMetricsV10, dprToDiceV10, spawnEncounterV10, TARGET_WIN_RATE_BANDS } from '../engine/encounter_director_v10.ts';
import type { DiceSpec, Difficulty, HeroCombatSheet, SpawnedEnemySpec } from '../engine/encounter_director_v10.ts';

import { resolveFinalDamage2024, getConcentrationDC2024 } from '../engine/damage_pipeline_2024.ts';
import { resolveFinalDamage2024 as runtimeDamage, getConcentrationDC2024 as runtimeDC } from '../packages/rules-engine/index.ts';
const classes: HeroCombatSheet['cls'][] = ['Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard'];
const difficulties: Difficulty[] = ['Low', 'Moderate', 'High', 'Boss'];
const plain = (patch: Partial<HeroCombatSheet> = {}): HeroCombatSheet => ({
 cls: 'Wizard', level: 1, maxHp: 20, tempHp: 5, ac: 15, atkBonus: 5,
 attacksPerAction: 1, weaponDice: { count: 1, sides: 8, flat: 3 },
 burstDice: { count: 0, sides: 6, flat: 0 }, burstUses: 0,
 healDice: { count: 0, sides: 4, flat: 0 }, healUses: 0, potions: 0,
 auraTempHpPerTurn: 0, resistancePhys: false, attunedItems: [], ...patch,
});
const close = (actual: number, expected: number, label: string): void => {
 assert.ok(Number.isFinite(actual), `${label}: finite result`);
 // JSON carries the same binary64 values. This allows only final arithmetic noise,
 // not integer dice differences, omitted modifiers or calibrated budget drift.
 assert.ok(Math.abs(actual - expected) <= 8 * Number.EPSILON * Math.max(1, Math.abs(expected)), `${label}: ${actual} != ${expected}`);
};

test('v10 dice averages retain zero dice, modifiers and every polyhedron', () => {
 for (const sides of [4, 6, 8, 10, 12, 20, 100]) {
  assert.equal(avgDice({ count: 2, sides, flat: 3 }), sides + 4);
 }
 assert.equal(avgDice({ count: 0, sides: 4, flat: 25 }), 25);
 assert.equal(avgDice({ count: 1, sides: 8, flat: -2 }), 2.5);
});

test('v10 DPR conversion retains author d6/d8 boundary, half-up ties and uncapped dice counts', () => {
 const examples: [number, DiceSpec][] = [
  [0, { count: 1, sides: 6, flat: 1 }],
  [4, {count:1,sides:6,flat:1}], [6, { count: 1, sides: 6, flat: 3 }], [6.000000001, { count: 1, sides: 8, flat: 2 }],
  [6.5, { count: 1, sides: 8, flat: 2 }], [7, { count: 1, sides: 8, flat: 3 }], [9, {count:1,sides:8,flat:5}], [11, {count:1,sides:8,flat:7}],
  [8, { count: 1, sides: 8, flat: 4 }], [13, { count: 2, sides: 8, flat: 4 }],
  [19.5, { count: 3, sides: 8, flat: 6 }], [26, { count: 4, sides: 8, flat: 8 }],
  [32.5, { count: 5, sides: 8, flat: 10 }], [65, { count: 10, sides: 8, flat: 20 }],
  [650, { count: 100, sides: 8, flat: 200 }],
 ];
 for (const [budget, expected] of examples) assert.deepEqual(dprToDiceV10(budget), expected, `DPR ${budget}`);
 assert.equal(budgets.length,24404);
});

test('v10 metrics retain independent literal DPR/EHP anchors and both hit clamps', () => {
 const sheet = plain();
 const metrics = computeHeroMetricsV10(sheet, 12, 3, false);
 close(metrics.edpr, 5.4075, 'normal DPR'); close(metrics.ehpRaw, 52.083333333333336, 'normal EHP');
 const low = computeHeroMetricsV10(sheet, 100, -100, false);
 const high = computeHeroMetricsV10(sheet, -100, 100, true);
 assert.equal(low.edpr, 4); close(low.ehpRaw, 108.69565217391303, 'enemy minimum hit');
 close(high.edpr, 7.33875, 'hero maximum hit'); close(high.ehpRaw, 26.881720430107528, 'enemy maximum hit');
});

test('v10 healing uses all twelve class efficiencies and saturates resources', () => {
 for (const cls of classes) {
  const sheet = plain({ cls, healUses: 1, healDice: { count: 0, sides: 4, flat: 10 } });
  const expected = cls === 'Paladin' || cls === 'Fighter' ? 62.083333333333336 : cls === 'Monk' ? 57.083333333333336 : 59.166666666666664;
  close(computeHeroMetricsV10(sheet, 12, 3, false).ehpRaw, expected, cls);
  const capped = { ...sheet, healUses: 1.5, potions: 1.5, auraTempHpPerTurn: 3 };
  assert.deepEqual(computeHeroMetricsV10({ ...capped, healUses: 100, potions: 100 }, 12, 3, false), computeHeroMetricsV10(capped, 12, 3, false));
 }
});

test('v10 burst caps, bonus dice, charged wand maximum and resistance stay distinct', () => {
 const sheet = plain({ burstDice: { count: 8, sides: 6, flat: 2 }, burstUses: 100 });
 const low = computeHeroMetricsV10(sheet, 12, 3, false);
 const high = computeHeroMetricsV10(sheet, 12, 3, true);
 assert.ok(high.edpr > low.edpr);
 assert.deepEqual(low, computeHeroMetricsV10({ ...sheet, burstUses: 1.85 }, 12, 3, false));
 assert.deepEqual(high, computeHeroMetricsV10({ ...sheet, burstUses: 2.45 }, 12, 3, true));
 const base = computeHeroMetricsV10(plain(), 12, 3, false);
 assert.deepEqual(computeHeroMetricsV10(plain({ bonusDice: { count: 0, sides: 6 } }), 12, 3, false), base);
 assert.ok(computeHeroMetricsV10(plain({ bonusDice: { count: 3, sides: 6 } }), 12, 3, false).edpr > base.edpr);
 const strong = { charges: 1, wandDice: { count: 12, sides: 8, flat: 10 } };
 const weak = { charges: 7, wandDice: { count: 1, sides: 4, flat: 0 } };
 assert.deepEqual(computeHeroMetricsV10(plain({ attunedItems: [{ ...strong, charges: 0 }] }), 12, 3, false), base);
 const best = computeHeroMetricsV10(plain({ attunedItems: [strong] }), 12, 3, false);
 assert.ok(best.edpr > base.edpr);
 assert.deepEqual(computeHeroMetricsV10(plain({ attunedItems: [weak, strong, strong] }), 12, 3, false), best);
 close(computeHeroMetricsV10(plain({ resistancePhys: true }), 12, 3, false).ehpRaw, 81.25, 'physical resistance');
});

test('v10 complete native spawn anchors work without a private kit', () => {
 assert.deepEqual(spawnEncounterV10(1, 'Low', 0, [plain()]), [{
  name: 'Standard', role: 'Standard', maxHp: 9, ac: 12, dexMod: 1, atkBonus: 3,
  damageDice: { count: 1, sides: 8, flat: 2 }, legendaryResistances: 0, hasLairActionInit20: false,
 }]);
 assert.deepEqual(spawnEncounterV10(1, 'Moderate', 0, [plain()]), [{
  name: 'Standard', role: 'Standard', maxHp: 12, ac: 13, dexMod: 2, atkBonus: 4,
  damageDice: { count: 1, sides: 8, flat: 3 }, legendaryResistances: 0, hasLairActionInit20: false,
 }]);
});

test('v10 all role branches retain boss resistance/lair metadata and immutable input sheets', () => {
 for (const level of [1, 2, 3, 5, 8, 20]) for (const size of [1, 2, 3, 4, 6]) for (const difficulty of difficulties) {
  const party = Array.from({ length: size }, () => plain({ level }));
  const before = structuredClone(party);
  const enemies = spawnEncounterV10(level, difficulty, 0, party);
  const roles = difficulty === 'Low' ? ['Standard'] : difficulty === 'Moderate' ? (size >= 3 ? ['Standard', 'Standard'] : ['Standard'])
   : level >= 2 ? [difficulty === 'High' ? 'Elite' : 'Boss', 'Minion'] : [difficulty === 'High' ? 'Elite' : 'Boss'];
  assert.deepEqual(enemies.map(e => e.role), roles);
  for (const enemy of enemies) {
   assert.equal(enemy.legendaryResistances, enemy.role === 'Boss' ? 1 : 0);
   assert.equal(enemy.hasLairActionInit20, enemy.role === 'Boss' && size >= 2);
  }
  assert.deepEqual(party, before, 'spawning never consumes hero resources');
 }
 assert.deepEqual(TARGET_WIN_RATE_BANDS, { Low: [82, 100], Moderate: [68, 92], High: [50, 76], Boss: [45, 73] });
});

const root = fileURLToPath(new URL('..', import.meta.url));
const sourceSha256 = '3a60c8171012727bea5b41ecb8c1d2ea12a101c59fe5f2b58fd944e1b5db07f9';
function adjacent(value: number, direction: -1 | 1): number {
 const floating = new Float64Array([value]);
 const bits = new BigUint64Array(floating.buffer);
 bits[0] += BigInt(direction);
 return floating[0];
}
const budgets = [...new Set([
 ...Array.from({ length: 2000 }, (_, i) => i + 1).flatMap(x => [adjacent(x,-1), x, adjacent(x,1)]),
 0, 0.1, 6 - 1e-9, 6, 6 + 1e-9, 7, 14, 24, 38,
 ...Array.from({ length: 16001 }, (_, index) => index / 8),
 ...Array.from({ length: 200 }, (_, index) => 6.5 * (index + 1)).flatMap(value => [value - 1e-9, adjacent(value, -1), value, adjacent(value, 1), value + 1e-9]),
 ...Array.from({ length: 2000 }, (_, index) => index + 0.5).flatMap(value => [adjacent(value, -1), value, adjacent(value, 1)]),
])];
interface Reference {
 sourceSha256: string;
 classes: string[];
 sheets: HeroCombatSheet[];
 metrics: [number, number, number, boolean, number, number][];
 encounters: { id: string; level: number; difficulty: Difficulty; rest: number; party: number[]; canonical: boolean; expected: Partial<SpawnedEnemySpec>[] }[];
 canonicalCount: number;
 dice: DiceSpec[]; damage: [number, number, number, number, number, number|null][];
}
let cachedReference: Reference | undefined;
function reference(): Reference {
 if (cachedReference) return cachedReference;
 const script = resolve(root, 'scripts', 'v14_master_dnd2024_world_physics_sim.py');
 const digest = () => createHash('sha256').update(readFileSync(script)).digest('hex');
 assert.equal(digest(), sourceSha256, 'verify v10 simulator SHA256 before Python executes');
 const result = spawnSync('python3', ['-IB', fileURLToPath(new URL('../scripts/v10-parity.py', import.meta.url)), script], {
  input: JSON.stringify(budgets), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 30000,
 });
 assert.equal(digest(), sourceSha256, 'v10 simulator remains byte-identical after comparison');
 assert.equal(result.error, undefined, String(result.error));
 assert.equal(result.status, 0, result.stderr);
 cachedReference = JSON.parse(result.stdout) as Reference;
 assert.equal(cachedReference.sourceSha256, sourceSha256);
 assert.deepEqual(cachedReference.classes, classes);
 assert.equal(cachedReference.sheets.length, 4815);
 assert.equal(cachedReference.metrics.length, 19260);
 assert.equal(cachedReference.encounters.length, 23040);
 assert.equal(cachedReference.dice.length, budgets.length);
 return cachedReference;
}

test('v10 real Python metrics match all twelve author classes L1–20, sizes, equipment and resource edges', () => {
 const expected = reference();
 for (const [index, ac, attack, hb, edpr, ehp] of expected.metrics) {
  const sheet = expected.sheets[index];
  const actual = computeHeroMetricsV10(sheet, ac, attack, hb);
  const label = `sheet ${index}/${sheet.cls}/L${sheet.level}/AC${ac}/ATK${attack}/HB${hb}`;
  close(actual.edpr, edpr, `${label} DPR`); close(actual.ehpRaw, ehp, `${label} EHP`);
 }
});

test('v10 full structured spawns match real Python for canonical 240 and extended 23040 cases', () => {
 const expected = reference();
 assert.equal(expected.canonicalCount, 240);
 assert.equal(expected.encounters.filter(c => c.canonical).length, 240);
 for (const scenario of expected.encounters) {
  const party = scenario.party.map(index => expected.sheets[index]);
  if (scenario.canonical && party.length === 4) {
   const rosters: Record<string,string[]> = {
    Classic4: ['Paladin','Cleric','Rogue','Wizard'], Wild4: ['Ranger','Druid','Monk','Warlock'],
    Fury4: ['Barbarian','Bard','Fighter','Sorcerer'],
   };
   assert.deepEqual(party.map(hero => hero.cls), rosters[scenario.id.split('/')[0]], scenario.id);
  }
  const actual = spawnEncounterV10(scenario.level, scenario.difficulty, scenario.rest, party).map(({ name, role, maxHp, ac, dexMod, atkBonus, damageDice }) => ({ name, role, maxHp, ac, dexMod, atkBonus, damageDice }));
  assert.deepEqual(actual, scenario.expected, scenario.id);
 }
});

test('v10 real Python DPR conversion matches dense grid, every half tie and bucket boundaries', () => {
 const expected = reference();
 console.log('DPR cross-language budgets:',budgets.length);
 budgets.forEach((budget, index) => assert.deepEqual(dprToDiceV10(budget), expected.dice[index], `DPR ${budget}`));
});

test('v10 full damage parity across threshold, immunity, reductions, save, evasion, resistance and vulnerability',()=>{
 const cases=reference().damage;
 assert.equal(cases.length, 10112);
 for (const [rawDamage,damageThreshold,flatReduction,mask,damage,dc] of cases) {
  const input={rawDamage,damageThreshold,flatReduction,immune:!!(mask&1),saveForHalfSucceeded:!!(mask&2),evasion:!!(mask&4),resistant:!!(mask&8),vulnerable:!!(mask&16)};
  const actual=resolveFinalDamage2024(input);
  assert.equal(actual,damage);assert.equal(getConcentrationDC2024(actual),dc);
  assert.equal(runtimeDamage(input),damage);assert.equal(runtimeDC(damage),dc);
 }
});
