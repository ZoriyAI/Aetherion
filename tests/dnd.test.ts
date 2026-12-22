import test from 'node:test';
import assert from 'node:assert/strict';
import * as dnd from '../packages/rules-engine/index.ts';
const sequence = (...values: number[]): dnd.RNG => {
 let index = 0; return () => { if (index >= values.length) throw new Error('Unexpected extra RNG call'); return values[index++]; };
};
const stats = { str: 16, dex: 14, con: 13, int: 12, wis: 15, cha: 8 };
test('six abilities, all18 skills, correct governing abilities and proficiency tiers', () => {
 assert.equal(dnd.ABILITIES.length, 6); assert.equal(Object.keys(dnd.SKILLS).length, 18);
 assert.equal(dnd.SKILLS.athletics, 'str'); assert.equal(dnd.SKILLS.sleightOfHand, 'dex');
 assert.equal(dnd.SKILLS.animalHandling, 'wis'); assert.equal(dnd.SKILLS.persuasion, 'cha');
 assert.equal(new Set<string>(Object.values(dnd.SKILLS)).has('con'), false);
 assert.deepEqual([1, 4, 5, 8, 9, 12, 13, 16, 17, 20].map(dnd.proficiency), [2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
 assert.equal(dnd.modifier(9), -1); assert.equal(dnd.modifier(8), -1);
 assert.equal(dnd.skillBonus(stats, 'athletics', 5, 'expertise', 1), 7);
 assert.equal(dnd.savingThrowBonus(14, 5), 2); assert.equal(dnd.savingThrowBonus(14, 5, true, 1), 3);
});
test('advantage/disadvantage cancel before consuming a second die', () => {
 assert.equal(dnd.rollD20(sequence(4, 17), true, false), 17);
 assert.equal(dnd.rollD20(sequence(4, 17), false, true), 4);
 assert.equal(dnd.rollD20(sequence(9), true, true), 9);
 assert.equal(dnd.rollD20(sequence(9)), 9);
 assert.throws(() => dnd.rollD20(sequence(21)), RangeError);
 assert.throws(() => dnd.rollD20(sequence(1.5)), RangeError);
});
test('checks and saves lack attack-specific automatic natural1/natural20', () => {
 assert.equal(dnd.resolveCheck(20, -8, 15).success, false);
 assert.equal(dnd.resolveSave(1, 20, 15).success, true);
 assert.equal(dnd.resolveAttack(1, 100, 10).hit, false);
 assert.equal(dnd.resolveAttack(20, -100, 99).critical, true);
 assert.equal(dnd.resolveAttack(20, 100, 10, { totalCover: true }).hit, false);
});
test('critical hits double all dice, never the static modifier', () => {
 assert.equal(dnd.rollDamage(sequence(4, 3, 2, 1), 2, 6, 3, true), 13);
 assert.equal(dnd.rollDamage(sequence(1), 1, 6, -4), 0);
 assert.equal(dnd.resolveAttack(12, 5, 16, { targetConditions: ['Unconscious'], distanceFeet: 5 }).critical, true);
 assert.equal(dnd.resolveAttack(12, 5, 16, { targetConditions: ['Unconscious'], distanceFeet: 10 }).critical, false);
 assert.equal(dnd.resolveAttack(1, 50, 16, { targetConditions: ['Paralyzed'], distanceFeet: 5 }).critical, false);
});
test('RL-02 v9.1 resistance before vulnerability, immunity overrides both', () => {
 assert.equal(dnd.damageAfterModifiers(7, { resistance: true }), 3);
 assert.equal(dnd.damageAfterModifiers(7, { vulnerability: true }), 14);
 assert.equal(dnd.damageAfterModifiers(7, { resistance: true, vulnerability: true }), 6);
 assert.equal(dnd.damageAfterModifiers(7, { immune: true, resistance: true, vulnerability: true }), 0);
 assert.throws(() => dnd.damageAfterModifiers(-1), RangeError);
});
test('2024 concentration bounded DC and exhaustion apply to all D20 tests', () => {
 assert.equal(dnd.concentrationDC(1), 10); assert.equal(dnd.concentrationDC(23), 11); assert.equal(dnd.concentrationDC(100), 30);
 assert.equal(dnd.testBonus(16, 5, true, 2), 2);
 assert.equal(dnd.deathSave(11, { success: 0, failure: 0 }, 1).failure, 1);
 assert.equal(dnd.deathSave(20, { success: 0, failure: 2 }, 5).revived, true);
});
test('death saves: nat1 two failures, nat20 revives, third success stabilizes, death terminal', () => {
 assert.equal(dnd.deathSave(1, { success: 1, failure: 1 }).dead, true);
 assert.equal(dnd.deathSave(9, { success: 0, failure: 2 }).dead, true);
 assert.equal(dnd.deathSave(10, { success: 2, failure: 2 }).stable, true);
 assert.deepEqual(dnd.deathSave(20, { success: 2, failure: 2 }), { success: 0, failure: 0, stable: false, dead: false, revived: true });
 assert.equal(dnd.deathSave(20, { success: 0, failure: 3 }).dead, true);
});
test('all15 condition identities, nested incapacitation and unconscious prone', () => {
 assert.equal(dnd.CONDITIONS.length, 15);
 assert.deepEqual(dnd.effectiveConditions(['Unconscious']), ['Unconscious', 'Incapacitated', 'Prone']);
 assert.equal(dnd.conditionEffects(['Stunned']).canConcentrate, false);
 assert.equal(dnd.conditionEffects(['Incapacitated']).canReact, false);
 assert.equal(dnd.conditionEffects(['Grappled']).canAct, true);
 assert.equal(dnd.conditionEffects(['Petrified']).allDamageResistance, true);
 assert.equal(dnd.conditionEffects(['Petrified']).poisonedConditionImmune, true);
});
test('STR/DEX saves auto-fail when helpless; restrained is disadvantage, not autofail', () => {
 for (const condition of ['Paralyzed', 'Petrified', 'Stunned', 'Unconscious'] as const) {
  assert.equal(dnd.resolveSavingThrow(20, 10, 12, 'dex', [condition]).success, false);
  assert.equal(dnd.resolveSavingThrow(20, 10, 12, 'wis', [condition]).success, true);
 }
 assert.equal(dnd.conditionEffects(['Restrained']).dexteritySaveDisadvantage, true);
 assert.equal(dnd.resolveSavingThrow(20, 10, 12, 'dex', ['Restrained']).success, true);
 assert.equal(dnd.conditionEffects(['Poisoned']).dexteritySaveDisadvantage, false);
});
test('fear, charm, deafness, blindness require their actual contextual trigger', () => {
 assert.equal(dnd.conditionEffects(['Frightened'], 0, { fearSourceVisible: false }).abilityCheckDisadvantage, false);
 assert.equal(dnd.conditionEffects(['Frightened'], 0, { fearSourceVisible: true }).abilityCheckDisadvantage, true);
 assert.equal(dnd.conditionEffects(['Charmed'], 0, { targetIsCharmer: true }).cannotHarmTarget, true);
 assert.equal(dnd.conditionEffects(['Charmed'], 0, { targetIsCharmer: false }).cannotHarmTarget, false);
 assert.equal(dnd.resolveAbilityCheck(20, 5, 10, ['Blinded'], { reliesOnSight: true }).success, false);
 assert.equal(dnd.resolveAbilityCheck(20, 5, 10, ['Deafened'], { reliesOnSight: true }).success, true);
 assert.equal(dnd.resolveAbilityCheck(20, 5, 10, ['Deafened'], { reliesOnHearing: true }).success, false);
});
test('prone distance, grapple target and concurrent condition advantages cancel', () => {
 assert.equal(dnd.attackAdvantage([], ['Prone'], { distanceFeet: 5 }).mode, 1);
 assert.equal(dnd.attackAdvantage([], ['Prone'], { distanceFeet: 10 }).mode, -1);
 assert.equal(dnd.attackAdvantage(['Poisoned'], ['Blinded']).mode, 0);
 assert.equal(dnd.attackAdvantage(['Grappled'], [], { targetIsGrappler: false }).mode, -1);
 assert.equal(dnd.attackAdvantage(['Grappled'], [], { targetIsGrappler: true }).mode, 0);
 assert.equal(dnd.attackAdvantage(['Invisible'], [], { canSeeInvisibleAttacker: true }).mode, 0);
});
test('2024 stunned permits movement; paralysis and grapples force speed0; exhaustion6 kills', () => {
 assert.equal(dnd.movementSpeed(30, ['Stunned']), 30);
 assert.equal(dnd.movementSpeed(30, ['Grappled']), 0);
 assert.equal(dnd.movementSpeed(30, ['Paralyzed']), 0);
 assert.equal(dnd.movementSpeed(30, [], 3), 15);
 assert.equal(dnd.movementSpeed(25, [], 5), 0);
 assert.equal(dnd.conditionEffects([], 6).dead, true);
});
test('passive perception, cover and spell saveDC retain exact totals', () => {
 assert.equal(dnd.passivePerception(5), 15);
 assert.equal(dnd.passivePerception(5, true), 20);
 assert.equal(dnd.passivePerception(5, false, true), 10);
 assert.equal(dnd.passivePerception(5, true, true), 15);
 assert.equal(dnd.spellSaveDC(18, 5), 15);
 assert.equal(dnd.coverBonus('half'), 2); assert.equal(dnd.coverBonus('three-quarters'), 5);
});
test('2024 surprise affects initiative, invisible and surprise cancel', () => {
 assert.deepEqual(dnd.initiative(sequence(18, 3), 14, { surprised: true }), { face: 3, total: 5 });
 assert.deepEqual(dnd.initiative(sequence(9), 14, { surprised: true, conditions: ['Invisible'] }), { face: 9, total: 11 });
 assert.deepEqual(dnd.initiative(sequence(19, 3), 14, { conditions: ['Incapacitated'] }), { face: 3, total: 5 });
});
test('2024 rest restores allHitDice, removes one exhaustion and enforces actual rest timing', () => {
 const before = { hp: 10, maxHp: 30, hitDice: 0, level: 5, exhaustion: 2, lastLongRestEndedAt: 0 };
 assert.throws(() => dnd.longRest(before, 959));
 const after = dnd.longRest(before, 960);
 assert.equal(after.hp, 30); assert.equal(after.hitDice, 5); assert.equal(after.exhaustion, 1); assert.equal(after.lastLongRestEndedAt, 1440);
 assert.equal(before.hp, 10, 'input is never mutated');
 assert.throws(() => dnd.longRest({ ...before, hp: 0 }, 960));
 const short = dnd.shortRestHealing(sequence(1, 8), { ...before, hitDice: 3 }, 2, 8, 8);
 assert.equal(short.hp, 17); assert.equal(short.hitDice, 1);
});
test('pilot2024 XP budget adds per-player budgets without enemy-count multipliers', () => {
 assert.equal(dnd.encounterBudget([1, 1, 1, 1], 'high'), 400);
 assert.equal(dnd.encounterBudget([5], 'high'), 1100);
 assert.equal(dnd.encounterBudget([1, 5], 'moderate'), 825);
 assert.throws(() => dnd.encounterBudget([6], 'low'), RangeError);
});
