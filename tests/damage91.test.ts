import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDamage, getConcentrationDC2024, grantTemporaryHP, resolveFinalDamage2024, type DamagePipelineInput, type DamageTarget } from '../packages/rules-engine/index.ts';
import { concentrationAfterDamage, resolveDamage } from '../src/systems.ts';

const target = (overrides: Partial<DamageTarget> = {}): DamageTarget => ({ hp: 200, maxHp: 200, tempHP: 0, level: 3, partySize: 2, concentrating: true, ...overrides });
const vectors: { name: string; input: DamagePipelineInput; damage: number; dc: number | null; tempHP?: number }[] = [
 { name: 'PHB odd reference', input: { rawDamage: 28, flatReduction: 5, resistant: true, vulnerable: true }, damage: 22, dc: 11 },
 { name: 'odd minimum', input: { rawDamage: 1, resistant: true, vulnerable: true }, damage: 0, dc: null },
 { name: 'odd seven', input: { rawDamage: 7, resistant: true, vulnerable: true }, damage: 6, dc: 10 },
 { name: 'even ten', input: { rawDamage: 10, resistant: true, vulnerable: true }, damage: 10, dc: 10 },
 { name: 'fully temporary HP absorbed', input: { rawDamage: 30 }, damage: 30, dc: 15, tempHP: 35 },
 { name: 'concentration cap', input: { rawDamage: 74 }, damage: 74, dc: 30 },
 { name: 'object raw threshold', input: { rawDamage: 14, damageThreshold: 15 }, damage: 0, dc: null },
];
for (const vector of vectors) test(`v9.1 mandatory vector: ${vector.name}`, () => {
 const { input } = vector;
 assert.equal(resolveFinalDamage2024(input), vector.damage);
 assert.equal(getConcentrationDC2024(vector.damage), vector.dc);
 const integrated = applyDamage({ target: target({ tempHP: vector.tempHP ?? 0 }), components: [{ type: 'fire', amount: input.rawDamage }],
  damageThreshold: input.damageThreshold, defenses: { flatReductions: input.flatReduction === undefined ? {} : { fire: input.flatReduction }, resistances: input.resistant ? ['fire'] : [], vulnerabilities: input.vulnerable ? ['fire'] : [] } });
 assert.equal(integrated.damage, vector.damage);
 assert.equal(integrated.concentration.dc, vector.dc);
 assert.equal(integrated.concentration.required, vector.damage > 0);
 if (vector.tempHP) { assert.equal(integrated.target.hp, 200); assert.equal(integrated.target.tempHP, 5); }
});
test('v9.1 odd and even edges retain per-stage rounding', () => {
 for (const [rawDamage, expected] of [[0, 0], [1, 0], [3, 2], [7, 6], [15, 14], [23, 22], [10, 10], [100, 100]]) {
  assert.equal(resolveFinalDamage2024({ rawDamage, resistant: true, vulnerable: true }), expected);
 }
 // Each division floors independently: 15 -> 7 (save) -> 3 (resistance) -> 6.
 assert.equal(resolveFinalDamage2024({ rawDamage: 15, saveForHalfSucceeded: true, resistant: true, vulnerable: true }), 6);
 const result = applyDamage({ target: target(), components: [{ type: 'fire', amount: 28 }], defenses: { flatReductions: { fire: 5 }, resistances: ['fire'], vulnerabilities: ['fire'] }, saveForHalfSucceeded: true });
 assert.equal(result.damage, 10); // 28 - 5 -> 11 -> 5 -> 10
 assert.equal(resolveDamage({ amount: 28, type: 'fire', flatReduction: 5, saveForHalfSucceeded: true, resistances: ['fire'], vulnerabilities: ['fire'] }).damage, 10);
});
test('v9.1 threshold and immunity precede flats; Evasion handles both save outcomes', () => {
 assert.equal(resolveFinalDamage2024({ rawDamage: 14, damageThreshold: 15, flatModifier: 100, vulnerable: true }), 0);
 assert.equal(resolveFinalDamage2024({ rawDamage: 15, damageThreshold: 15, flatReduction: 5, vulnerable: true }), 20);
 assert.equal(resolveFinalDamage2024({ rawDamage: 50, immune: true, flatModifier: 10, vulnerable: true }), 0);
 assert.equal(resolveFinalDamage2024({ rawDamage: 1, flatReduction: 5, vulnerable: true }), 0);
 assert.equal(resolveFinalDamage2024({ rawDamage: 23, evasion: true, saveForHalfSucceeded: true, vulnerable: true }), 0);
 assert.equal(resolveFinalDamage2024({ rawDamage: 23, evasion: true, saveForHalfSucceeded: false, resistant: true, vulnerable: true }), 10);
 for (const success of [true, false]) {
  const result = applyDamage({ target: target(), components: [{ type: 'fire', amount: 23 }], evasion: true, saveForHalfSucceeded: success });
  assert.equal(result.damage, success ? 0 : 11); assert.equal(result.concentration.dc, success ? null : 10);
 }
 const modified = applyDamage({ target: target(), components: [{ type: 'fire', amount: 5 }], defenses: { flatModifiers: { fire: -10 }, vulnerabilities: ['fire'] } });
 assert.equal(modified.damage, 0);
});
test('v9.1 temporary HP recipient can keep old or replace with a smaller grant', () => {
 assert.equal(grantTemporaryHP(20, 5, 'keep'), 20); assert.equal(grantTemporaryHP(20, 5, 'replace'), 5);
 assert.equal(grantTemporaryHP(5, 20, 'keep'), 5); assert.equal(grantTemporaryHP(5, 20, 'replace'), 20);
 assert.equal(grantTemporaryHP(20, 5), 20); assert.throws(() => grantTemporaryHP(1, 2, 'stack' as never), RangeError);
 const down = target({ hp: 0, stable: true, tempHP: grantTemporaryHP(10, 5, 'replace') });
 const unchanged = applyDamage({ target: down, components: [] });
 assert.equal(unchanged.target.hp, 0); assert.equal(unchanged.unconscious, true); assert.equal(unchanged.target.stable, true);
});
test('v9.1 full final damage triggers CON even when temporary HP absorbs it all', () => {
 const result = applyDamage({ target: target({ tempHP: 35 }), components: [{ type: 'fire', amount: 30 }], concentrationSaveTotal: 14 });
 assert.equal(result.target.hp, 200); assert.equal(result.hpDamage, 0); assert.equal(result.concentration.dc, 15);
 assert.equal(result.target.concentrating, false); assert.equal(result.concentration.ended, true);
 assert.deepEqual(concentrationAfterDamage(0, -5), { required: false, dc: null, maintained: true });
 assert.equal(getConcentrationDC2024(59), 29); assert.equal(getConcentrationDC2024(60), 30); assert.equal(getConcentrationDC2024(61), 30);
});
test('v9.1 Bloodied is positive HP at or below floored half maximum', () => {
 for (const [hp, bloodied] of [[11, false], [10, true], [1, true], [0, false]] as const) {
  const result = applyDamage({ target: target({ hp: 21, maxHp: 21 }), components: [{ type: 'fire', amount: 21 - hp }] });
  assert.equal(result.bloodied, bloodied); assert.equal(result.target.hp, hp);
 }
 assert.equal(applyDamage({ target: target({ hp: 1, maxHp: 1 }), components: [] }).bloodied, false);
});
test('v9.1 zero-HP damage uses full finalDamage for instant death even through temporary HP', () => {
 for (const protection of [{ level: 1, partySize: 1 }, { level: 2, partySize: 4 }, { level: 3, partySize: 2 }]) {
  const result = applyDamage({ target: target({ ...protection, hp: 0, maxHp: 20, tempHP: 50, stable: true }), components: [{ type: 'fire', amount: 20 }] });
  assert.equal(result.instantDeath, true); assert.equal(result.target.dead, true); assert.equal(result.target.stable, false); assert.equal(result.target.death.failure, 3);
 }
 const result = applyDamage({ target: target({ hp: 0, maxHp: 20, tempHP: 50, stable: true }), components: [{ type: 'fire', amount: 19 }] });
 assert.equal(result.instantDeath, false); assert.equal(result.target.death.failure, 1); assert.equal(result.target.stable, false);
 const immune = applyDamage({ target: target({ hp: 0, maxHp: 20, stable: true }), components: [{ type: 'fire', amount: 100 }], defenses: { immunities: ['fire'] } });
 assert.equal(immune.target.stable, true); assert.equal(immune.target.death.failure, 0);
});
test('v9.1 pipeline rejects unsafe and malformed numbers without inventing damage', () => {
 for (const rawDamage of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => resolveFinalDamage2024({ rawDamage }), RangeError);
 assert.throws(() => resolveFinalDamage2024({ rawDamage: 1, flatReduction: -1 }), RangeError);
 assert.throws(() => resolveFinalDamage2024({ rawDamage: Number.MAX_SAFE_INTEGER, vulnerable: true }), RangeError);
 assert.throws(() => getConcentrationDC2024(-1), RangeError);
 assert.throws(() => applyDamage({ target: target(), components: [], defenses: { flatModifiers: { fire: NaN } } }), RangeError);
});
