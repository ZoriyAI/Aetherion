import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMulticlass2024, resolveObjectDamage2024 } from '../engine/dnd2024_core_mechanics_v13.ts';
import { spellSlotsFor } from '../src/classes.ts';

test('BUG-004: active core rounds combined half-caster levels up per SRD 5.2.1 p25', () => {
 const base = { fullCasterLevels: 3, thirdCasterLevels: 0, extraAttackSources: 2 };
 const examples = [
  { half: 0, level: 3, slots: [4, 2, 0] },
  { half: 1, level: 4, slots: [4, 3, 0] },
  { half: 2, level: 4, slots: [4, 3, 0] },
  { half: 3, level: 5, slots: [4, 3, 2] },
  { half: 4, level: 5, slots: [4, 3, 2] },
  { half: 5, level: 6, slots: [4, 3, 3] },
 ];
 for (const c of examples) {
  const result = computeMulticlass2024({ ...base, halfCasterLevels: c.half });
  assert.equal(result.effectiveCasterLevel, c.level);
  assert.deepEqual(result.spellSlots.slice(0, 3), c.slots);
  assert.equal(result.effectiveExtraAttacks, 1, 'Extra Attack sources still do not stack');
 }
 assert.equal(computeMulticlass2024({ ...base, halfCasterLevels: 5, thirdCasterLevels: 5 }).effectiveCasterLevel, 7,
  'third-caster contribution keeps its own rounding down');
 const slots = computeMulticlass2024({ ...base, halfCasterLevels: 5 }).spellSlots;
 slots[0] = 999;
 assert.equal(computeMulticlass2024({ ...base, halfCasterLevels: 5 }).spellSlots[0], 4);
});

test('BUG-004: character slots expose corrected Paladin and Ranger progression', () => {
 for (const classId of ['paladin', 'ranger'] as const) {
  const slots = spellSlotsFor([{ classId, level: 5 }, { classId: 'sorcerer', level: 3 }]);
  assert.equal(slots.casterLevel, 6);
  assert.deepEqual(slots.standardMax, [4, 3, 3, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(spellSlotsFor([{ classId, level: 1 }]).standardMax, [2, 0, 0, 0, 0, 0, 0, 0, 0]);
 }
 const combined = spellSlotsFor([{ classId: 'paladin', level: 1 }, { classId: 'ranger', level: 2 }, { classId: 'wizard', level: 1 }]);
 assert.equal(combined.casterLevel, 3, 'combine half-caster levels before rounding once');
});

test('BUG-014: active cloth fire checks doc20 raw threshold before vulnerability', () => {
 const cloth = { material: 'Cloth' as const, size: 'Small' as const, resilient: true, damageThreshold: 10, rawDamage: 6, damageType: 'Fire' as const };
 const before = structuredClone(cloth);
 assert.deepEqual(resolveObjectDamage2024(cloth), { objectAc: 11, baseHp: 10, finalDamage: 0, destroyed: false });
 assert.equal(resolveObjectDamage2024({ ...cloth, rawDamage: 9 }).finalDamage, 0);
 assert.equal(resolveObjectDamage2024({ ...cloth, rawDamage: 10 }).finalDamage, 20, 'equality admits the entire instance');
 assert.equal(resolveObjectDamage2024({ ...cloth, rawDamage: 11 }).finalDamage, 22);
 assert.equal(resolveObjectDamage2024({ ...cloth, damageThreshold: 0 }).finalDamage, 12);
 for (const damageType of ['Poison', 'Psychic'] as const)
  assert.equal(resolveObjectDamage2024({ ...cloth, rawDamage: 100, damageType }).finalDamage, 0);
 assert.equal(resolveObjectDamage2024({ ...cloth, rawDamage: 10, damageType: 'Slashing' }).finalDamage, 10);
 assert.deepEqual(cloth, before, 'active calculation preserves the original input');
});
