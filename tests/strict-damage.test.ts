import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDamage, DAMAGE_TYPES, damageAfterModifiers, grantTemporaryHP, resolveAttackDamage, resolveDeathSavingThrow, type DamageTarget, type RNG } from '../packages/rules-engine/index.ts';
import { resolveDamage } from '../src/systems.ts';

const target = (overrides: Partial<DamageTarget> = {}): DamageTarget => ({ hp: 20, maxHp: 20, tempHP: 0, level: 3, partySize: 2, ...overrides });
const hit = (amount: number, overrides: Partial<DamageTarget> = {}, critical = false) => applyDamage({ target: target(overrides), components: [{ type: 'fire', amount }], critical });
const sequence = (...faces: number[]): RNG => { let index = 0; return () => { if (index >= faces.length) throw new Error('Unexpected RNG call'); return faces[index++]; }; };

test('RL02 all13 types support immunity, resistance then vulnerability, without stacking', () => {
 assert.equal(DAMAGE_TYPES.length, 13); assert.equal(new Set(DAMAGE_TYPES).size, 13);
 for (const type of DAMAGE_TYPES) {
  const run = (defenses: Parameters<typeof applyDamage>[0]['defenses']) => applyDamage({ target: target(), components: [{ type, amount: 7 }], defenses });
  assert.equal(run({}).damage, 7);
  assert.equal(run({ resistances: [type, type] }).damage, 3);
  assert.equal(run({ vulnerabilities: [type, type] }).damage, 14);
  assert.equal(run({ resistances: [type], vulnerabilities: [type] }).damage, 6);
  assert.equal(run({ immunities: [type], resistances: [type], vulnerabilities: [type] }).damage, 0);
 }
 assert.equal(damageAfterModifiers(7, { resistance: true, vulnerability: true }), 6);
 assert.equal(resolveDamage({ amount: 15, type: 'fire', flatModifier: 2, resistances: ['fire'], vulnerabilities: ['fire'] }).damage, 16);
});
test('RL02 shared typed damage is grouped before rounding; flat reduction precedes multipliers', () => {
 const result = applyDamage({ target: target(), components: [{ type: 'fire', amount: 3 }, { type: 'fire', amount: 4 }, { type: 'cold', amount: 3 }], defenses: { flatReductions: { fire: 2 }, resistances: ['fire', 'cold'], vulnerabilities: ['fire'] } });
 assert.equal(result.rawDamage, 10); assert.equal(result.damage, 5);
 assert.deepEqual(result.byType.map(part => part.damage), [4, 1]);
 assert.equal(applyDamage({ target: target(), components: [{ type: 'fire', amount: 1 }, { type: 'fire', amount: 1 }], defenses: { resistances: ['fire'] } }).damage, 1);
});
test('RL02 temporaryHP does not stack, absorbs first, and never heals a dying target', () => {
 assert.equal(grantTemporaryHP(8, 5), 8); assert.equal(grantTemporaryHP(8, 11), 11);
 const before = target({ tempHP: 5 }); const result = applyDamage({ target: before, components: [{ type: 'acid', amount: 8 }] });
 assert.equal(result.absorbed, 5); assert.equal(result.target.tempHP, 0); assert.equal(result.target.hp, 17); assert.equal(before.tempHP, 5);
 assert.equal(hit(5, { tempHP: 8 }).target.tempHP, 3);
 const down = target({ hp: 0, tempHP: grantTemporaryHP(0, 10) });
 assert.equal(down.hp, 0); assert.equal(resolveDeathSavingThrow({ target: down, face: 10 }).target.death.success, 1);
});
test('RL02 massive damage uses HP overflow after temporaryHP, including exact threshold', () => {
 assert.equal(hit(25, { hp: 5 }).instantDeath, true);
 assert.equal(hit(24, { hp: 5 }).instantDeath, false);
 const buffered = hit(25, { hp: 5, tempHP: 1 });
 assert.equal(buffered.overflow, 19); assert.equal(buffered.instantDeath, false);
 const dead = hit(25, { hp: 5 }); assert.equal(dead.target.dead, true); assert.equal(dead.target.death.failure, 3); assert.equal(dead.deathSavesRequired, false);
});
test('v8 massive death protection applies in Solo at any level and L1–2 at any party size', () => {
 for (const overrides of [{ partySize: 1, level: 20 }, { partySize: 4, level: 1 }, { partySize: 2, level: 2 }]) {
  const result = hit(200, overrides); assert.equal(result.instantDeath, false); assert.equal(result.unconscious, true); assert.equal(result.deathSavesRequired, true);
 }
 assert.equal(hit(40, { level: 3, partySize: 2 }).instantDeath, true);
});
test('damage at zero adds one failure, critical adds two, even through temporaryHP', () => {
 assert.equal(hit(1, { hp: 0 }).target.death.failure, 1);
 assert.equal(hit(1, { hp: 0 }, true).target.death.failure, 2);
 assert.equal(hit(1, { hp: 0, tempHP: 10 }).target.death.failure, 1);
 assert.equal(hit(1, { hp: 0, death: { success: 1, failure: 2 } }).target.dead, true);
 assert.equal(hit(0, { hp: 0 }).target.death.failure, 0);
 const stable = hit(1, { hp: 0, stable: true, death: { success: 3, failure: 2 } });
 assert.equal(stable.target.stable, false); assert.deepEqual(stable.target.death, { success: 0, failure: 1 });
});
test('concentration sees all damage including temporaryHP absorption and caps at DC30', () => {
 const run = (amount: number, save?: number, overrides: Partial<DamageTarget> = {}) => applyDamage({ target: target({ hp: 200, maxHp: 200, concentrating: true, ...overrides }), components: [{ type: 'psychic', amount }], concentrationSaveTotal: save });
 assert.equal(run(0).concentration.required, false); assert.equal(run(0).concentration.maintained, true);
 assert.equal(run(23).concentration.dc, 11); assert.equal(run(23).concentration.maintained, null);
 assert.equal(run(100).concentration.dc, 30);
 assert.equal(run(23, 10).target.concentrating, false); assert.equal(run(23, 11).target.concentrating, true);
 assert.equal(run(23, 11, { tempHP: 50 }).concentration.dc, 11);
 const fallen = run(200); assert.equal(fallen.concentration.required, false); assert.equal(fallen.concentration.ended, true); assert.equal(fallen.target.concentrating, false);
 assert.equal(applyDamage({ target: target({ concentrating: true }), components: [{ type: 'fire', amount: 5 }], defenses: { immunities: ['fire'] } }).concentration.required, false);
});
test('attack pipeline natural1 misses without damage rolls; natural20 hits arbitrary AC', () => {
 const attack = { target: target({ hp: 100, maxHp: 100 }), face: 1, attackBonus: 100, ac: 1, dice: [{ type: 'slashing' as const, count: 1, sides: 8 as const, bonus: 3 }] };
 const miss = resolveAttackDamage(attack, sequence()); assert.equal(miss.attack.hit, false); assert.equal(miss.damage, 0); assert.deepEqual(miss.rolls, []);
 const crit = resolveAttackDamage({ ...attack, face: 20, attackBonus: -100, ac: 100 }, sequence(3, 4));
 assert.equal(crit.attack.critical, true); assert.equal(crit.damage, 10); assert.deepEqual(crit.rolls[0].faces, [3, 4]);
 const covered = resolveAttackDamage({ ...attack, face: 20, totalCover: true }, sequence()); assert.equal(covered.attack.hit, false);
});
test('critical doubles all weapon and rider dice while each flat modifier applies once', () => {
 const result = resolveAttackDamage({ target: target({ hp: 100, maxHp: 100 }), face: 20, attackBonus: 0, ac: 15, dice: [
  { type: 'piercing', count: 1, sides: 8, bonus: 3 }, { type: 'piercing', count: 2, sides: 6 }, { type: 'radiant', count: 2, sides: 8, bonus: 2 },
 ] }, sequence(1, 2, 3, 4, 5, 6, 7, 8, 1, 2));
 assert.equal(result.damage, 44); assert.deepEqual(result.rolls.map(roll => roll.faces.length), [2, 4, 4]);
});
test('helpless melee target is an automatic critical on a hit, never on a miss', () => {
 const input = { target: target({ hp: 0, tempHP: 10 }), face: 12, attackBonus: 5, ac: 15, targetConditions: ['Unconscious' as const], distanceFeet: 5, dice: [{ type: 'slashing' as const, count: 1, sides: 4 as const }] };
 const critical = resolveAttackDamage(input, sequence(1, 1)); assert.equal(critical.attack.critical, true); assert.equal(critical.target.death.failure, 2);
 assert.equal(resolveAttackDamage({ ...input, distanceFeet: 10 }, sequence(1)).attack.critical, false);
 assert.equal(resolveAttackDamage({ ...input, face: 1 }, sequence()).attack.critical, false);
});
test('death saves implement natural1, natural20, three successes/failures, and exhaustion', () => {
 assert.equal(resolveDeathSavingThrow({ target: target({ hp: 0, death: { success: 0, failure: 1 } }), face: 1 }).target.dead, true);
 const revived = resolveDeathSavingThrow({ target: target({ hp: 0, death: { success: 2, failure: 2 } }), face: 20, exhaustion: 5 });
 assert.equal(revived.target.hp, 1); assert.equal(revived.revived, true); assert.deepEqual(revived.target.death, { success: 0, failure: 0 });
 const stable = resolveDeathSavingThrow({ target: target({ hp: 0, death: { success: 2, failure: 2 } }), face: 10 });
 assert.equal(stable.target.stable, true); assert.equal(stable.target.hp, 0);
 assert.equal(resolveDeathSavingThrow({ target: stable.target }).required, false);
 assert.equal(resolveDeathSavingThrow({ target: target({ hp: 0, death: { success: 0, failure: 2 } }), face: 9 }).target.dead, true);
 assert.equal(resolveDeathSavingThrow({ target: target({ hp: 0 }), face: 11, exhaustion: 1 }).target.death.failure, 1);
 assert.equal(resolveDeathSavingThrow({ target: target() }).required, false);
 assert.equal(resolveDeathSavingThrow({ target: target({ hp: 0, dead: true }), face: 20 }).revived, false);
});
test('v8 object threshold admits raw damage before vulnerabilities or flat reductions', () => {
 const run = (amount: number) => applyDamage({ target: target(), damageThreshold: 5, components: [{ type: 'fire', amount }], defenses: { vulnerabilities: ['fire'] } });
 assert.equal(run(3).damage, 0); assert.equal(run(3).belowThreshold, true); assert.equal(run(5).damage, 10);
});
test('transitions preserve complete input state and reject malformed HP, types and RNG', () => {
 const input = { target: target({ hp: 5, concentrating: true, death: { success: 0, failure: 0 } }), components: [{ type: 'acid' as const, amount: 1 }] };
 const before = structuredClone(input); const output = applyDamage(input); output.target.death.failure = 2; assert.deepEqual(input, before);
 for (const overrides of [{ hp: -1 }, { hp: 21 }, { maxHp: 0 }, { tempHP: -1 }, { level: 0 }, { partySize: 0 }, { death: { success: 0, failure: 4 } }]) assert.throws(() => hit(1, overrides), RangeError);
 assert.throws(() => applyDamage({ ...input, components: [{ type: 'physical' as never, amount: 1 }] }), RangeError);
 assert.throws(() => hit(-1), RangeError); assert.throws(() => hit(1.5), RangeError);
 assert.throws(() => resolveDeathSavingThrow({ target: target({ hp: 0 }) }), /requires/);
 assert.throws(() => resolveAttackDamage({ target: target(), face: 20, attackBonus: 0, ac: 10, dice: [{ type: 'fire', count: 1, sides: 4 }] }, sequence(5)), RangeError);
 assert.throws(() => damageAfterModifiers(Number.MAX_SAFE_INTEGER, { vulnerability: true }), RangeError);
});
