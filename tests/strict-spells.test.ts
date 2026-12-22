import test from 'node:test';
import assert from 'node:assert/strict';
import { applyHealing, areaAffectsPoint, areaContainsPoint, beginSpellCast, completeSpellCast, moveEmanation,
 openCounterspellWindow, resolveCounterspellWindow, resolveSaveDamage, rollHealingSpell, useHealingPotion } from '../packages/rules-engine/spells.ts';
import type { SpellArea, SpellCastIntent, SpellTurnState } from '../packages/rules-engine/spells.ts';
import type { RNG } from '../packages/rules-engine/index.ts';

const sequence = (...values: number[]): RNG => {
 let index = 0;
 return (min, max) => {
  assert.ok(index < values.length, 'Unexpected extra RNG call');
  const value = values[index++]; assert.ok(value >= min && value <= max); return value;
 };
};
const actor = (actorId = 'target'): SpellTurnState => ({ actorId, actionsRemaining: 1, bonusActionAvailable: true, reactionAvailable: true,
 standardSlots: [4, 3, 2, 1, 0, 0, 0, 0, 1], pactSlots: { level: 3, remaining: 2 }, slotSpentOnTurn: null,
 conditions: [], exhaustion: 0, raging: false, pendingCast: null });
const intent = (patch: Partial<SpellCastIntent> = {}): SpellCastIntent => ({ castId: 'cast1', turnId: 'round1/target', spellId: 'fireball',
 spellLevel: 3, cost: 'action', payment: { kind: 'slot', level: 3, pool: 'standard' }, components: ['V', 'S', 'M'], ...patch });
const window = (target = beginSpellCast(actor(), intent()), counterspeller = actor('counter')) => openCounterspellWindow({
 target, counterspeller, castId: 'counter1', turnId: 'round1/target', payment: { kind: 'slot', level: 3, pool: 'standard' },
 distanceFeet: 60, canSeeCaster: true, saveDC: 15, targetConSaveBonus: 3,
});

test('Counterspell failed CON save wastes action and preserves target slot and turn expenditure', () => {
 const source = actor(); const target = beginSpellCast(source, intent());
 assert.equal(source.actionsRemaining, 1); assert.equal(target.actionsRemaining, 0); assert.equal(target.standardSlots[2], 2);
 const result = resolveCounterspellWindow(window(target), sequence(11));
 assert.ok(result.save); assert.equal(result.save.total, 14); assert.equal(result.countered, true); assert.equal(result.target.effectApplies, false);
 assert.equal(result.target.state.actionsRemaining, 0); assert.equal(result.target.state.standardSlots[2], 2);
 assert.equal(result.target.state.slotSpentOnTurn, null); assert.equal(result.target.slotExpended, false);
 assert.equal(result.counterspeller.state.reactionAvailable, false); assert.equal(result.counterspeller.state.standardSlots[2], 1);
 assert.equal(result.counterspeller.slotExpended, true);
});

test('Counterspell successful CON save consumes both slots and target action without automatic natural success', () => {
 const result = resolveCounterspellWindow(window(), sequence(12));
 assert.ok(result.save); assert.equal(result.save.total, 15); assert.equal(result.countered, false); assert.equal(result.target.effectApplies, true);
 assert.equal(result.target.state.standardSlots[2], 1); assert.equal(result.target.state.slotSpentOnTurn, 'round1/target');
 const highDC = window(); highDC.saveDC = 24;
 assert.equal(resolveCounterspellWindow(highDC, sequence(20)).countered, true);
 const highBonus = window(); highBonus.targetConSaveBonus = 14;
 assert.equal(resolveCounterspellWindow(highBonus, sequence(1)).countered, false);
});

test('Counterspell preserves Bonus Action and Reaction expenditure kinds when interrupting targets', () => {
 for (const cost of ['bonusAction', 'reaction'] as const) {
  const result = resolveCounterspellWindow(window(beginSpellCast(actor(), intent({ cost }))), sequence(1));
  assert.equal(result.target.state.actionsRemaining, 1); assert.equal(result.target.state.standardSlots[2], 2);
  assert.equal(cost === 'bonusAction' ? result.target.state.bonusActionAvailable : result.target.state.reactionAvailable, false);
 }
});

test('Counterspell validates sight, exact range, actual components, open window and Reaction before rolling', () => {
 const base = { target: beginSpellCast(actor(), intent()), counterspeller: actor('counter'), castId: 'counter1', turnId: 'round1/target',
  payment: { kind: 'slot', level: 3, pool: 'standard' } as const, distanceFeet: 60, canSeeCaster: true, saveDC: 15, targetConSaveBonus: 3 };
 for (const patch of [{ canSeeCaster: false }, { distanceFeet: 60.01 }, { distanceFeet: NaN }, { turnId: 'other' },
  { target: actor() }, { target: beginSpellCast(actor(), intent({ components: [] })) }, { counterspeller: { ...actor('counter'), reactionAvailable: false } },
  { payment: { kind: 'slot', level: 2, pool: 'standard' } as const }]) assert.throws(() => openCounterspellWindow({ ...base, ...patch }), RangeError);
 assert.doesNotThrow(() => openCounterspellWindow({ ...base, target: beginSpellCast(actor(), intent({ components: ['M'] })) }));
});

test('Counterspell uses ordinary CON saves rather than concentration advantage and permits lower level interruptions', () => {
 const target = beginSpellCast(actor(), intent({ spellLevel: 9, payment: { kind: 'slot', level: 9, pool: 'standard' } }));
 const w = window(target); w.saveAdvantage = true; w.saveDisadvantage = true;
 const result = resolveCounterspellWindow(w, sequence(11));
 assert.equal(result.countered, true); assert.equal(result.target.state.standardSlots[8], 1);
});

test('Slotless spells remain slotless when countered; standard and pact pools share one turn limit', () => {
 const slotless = beginSpellCast(actor(), intent({ payment: { kind: 'slotless' } }));
 const interrupted = resolveCounterspellWindow(window(slotless), sequence(1)).target;
 assert.deepEqual(interrupted.state.standardSlots, actor().standardSlots); assert.equal(interrupted.state.slotSpentOnTurn, null);
 const cast = beginSpellCast(actor(), intent({ payment: { kind: 'slot', level: 3, pool: 'pact' } }));
 const completed = completeSpellCast(cast, 'cast1', 'resolved').state;
 assert.equal(completed.pactSlots.remaining, 1);
 assert.throws(() => beginSpellCast(completed, intent({ castId: 'cast2', cost: 'bonusAction' })), /one spell slot/);
 assert.doesNotThrow(() => beginSpellCast(completed, intent({ castId: 'cast2', cost: 'bonusAction', spellLevel: 0, payment: { kind: 'slotless' } })));
});

test('A Reaction may expend a slot on another global turn without resetting the actor own-turn resources', () => {
 const state = completeSpellCast(beginSpellCast(actor(), intent()), 'cast1', 'resolved').state;
 const next = beginSpellCast(state, intent({ castId: 'reaction1', turnId: 'round1/enemy', cost: 'reaction' }));
 assert.equal(completeSpellCast(next, 'reaction1', 'resolved').state.slotSpentOnTurn, 'round1/enemy');
});

test('Countered slot permits a different Bonus Action slot cast on the same turn', () => {
 const result = resolveCounterspellWindow(window(), sequence(1));
 const cast = beginSpellCast(result.target.state, intent({ castId: 'word1', spellId: 'healing-word', spellLevel: 1, cost: 'bonusAction', payment: { kind: 'slot', level: 1, pool: 'standard' } }));
 assert.equal(completeSpellCast(cast, 'word1', 'resolved').state.standardSlots[0], 3);
});

test('A pending slot reserves the turn limit while slotless defensive Reactions remain legal', () => {
 const pending = beginSpellCast(actor(), intent());
 assert.throws(() => beginSpellCast(pending, intent({ castId: 'defense', spellId: 'counterspell', cost: 'reaction' })), /one spell slot/);
 const defending = beginSpellCast(pending, intent({ castId: 'defense', spellId: 'counterspell', cost: 'reaction', payment: { kind: 'slotless' } }));
 assert.equal(defending.suspendedCasts?.[0].castId, 'cast1');
 const defended = completeSpellCast(defending, 'defense', 'resolved');
 assert.equal(defended.state.pendingCast?.castId, 'cast1'); assert.equal(defended.state.reactionAvailable, false);
 assert.equal(defended.state.standardSlots[2], 2);
 assert.equal(completeSpellCast(defended.state, 'cast1', 'resolved').state.standardSlots[2], 1);
});

test('A countered Counterspell closes without a target save or expending its interrupted slot', () => {
 const original = window();
 const nested = openCounterspellWindow({ target: original.counterspeller, counterspeller: original.target,
  castId: 'defensiveCounter', turnId: 'round1/target', payment: { kind: 'slotless' }, distanceFeet: 60, canSeeCaster: true,
  saveDC: 15, targetConSaveBonus: 0 });
 const defense = resolveCounterspellWindow(nested, sequence(1));
 assert.equal(defense.countered, true); assert.equal(defense.target.slotExpended, false);
 const result = resolveCounterspellWindow({ ...original, target: defense.counterspeller.state }, sequence(), defense.target);
 assert.equal(result.save, null); assert.equal(result.countered, false); assert.equal(result.target.slotExpended, true);
 assert.equal(result.target.state.reactionAvailable, false); assert.equal(result.target.state.standardSlots[2], 1);
 assert.equal(result.counterspeller.state.standardSlots[2], 2);
});

test('Closed or wrong spell windows cannot spend slots again and inputs remain immutable', () => {
 const pending = beginSpellCast(actor(), intent()); const source = structuredClone(pending);
 assert.throws(() => completeSpellCast(pending, 'wrong', 'resolved'), RangeError);
 const complete = completeSpellCast(pending, 'cast1', 'resolved');
 assert.deepEqual(pending, source); assert.throws(() => completeSpellCast(complete.state, 'cast1', 'resolved'), RangeError);
 assert.throws(() => beginSpellCast({ ...actor(), conditions: ['Unconscious'] }, intent()), /cannot act/);
 assert.throws(() => beginSpellCast({ ...actor(), raging: true }, intent()), /raging/);
 assert.throws(() => beginSpellCast(actor(), intent({ spellLevel: 2, payment: { kind: 'slot', level: 2, pool: 'pact' } })), /No requested/);
});

test('Cure Wounds and Healing Word roll 2024 dice and two additional dice per slot level', () => {
 assert.deepEqual(rollHealingSpell('cure-wounds', 1, 3, sequence(8, 1)), { spell: 'cure-wounds', rolls: [8, 1], amount: 12, cost: 'action', notation: '2d8+3' });
 assert.deepEqual(rollHealingSpell('healing-word', 2, 2, sequence(1, 2, 3, 4)), { spell: 'healing-word', rolls: [1, 2, 3, 4], amount: 12, cost: 'bonusAction', notation: '4d4+2' });
 assert.equal(rollHealingSpell('cure-wounds', 3, -5, sequence(1, 1, 1, 1, 1, 1)).amount, 1);
 assert.equal(rollHealingSpell('healing-word', 1, -5, sequence(1, 1)).amount, 0);
 assert.throws(() => rollHealingSpell('healing-word', 0, 3), RangeError);
 assert.throws(() => rollHealingSpell('cure-wounds', 10, 3), RangeError);
 assert.throws(() => rollHealingSpell('cure-wounds', 1, 3, () => 1.5), RangeError);
});

test('Healing caps at maximum HP, revives living zero HP targets and never restores dead creatures', () => {
 assert.deepEqual(applyHealing({ hp: 0, maxHp: 20, dead: false }, 7), { hp: 7, maxHp: 20, dead: false, restored: 7, regainedConsciousness: true, resetDeathSaves: true });
 assert.equal(applyHealing({ hp: 18, maxHp: 20, dead: false }, 20).restored, 2);
 assert.equal(applyHealing({ hp: 0, maxHp: 20, dead: true }, 20).hp, 0);
 assert.equal(applyHealing({ hp: 0, maxHp: 20, dead: false }, 0).resetDeathSaves, false);
});

test('Potion of Healing rolls 2d4+2 as Bonus Action including administering within five feet', () => {
 const source = actor(); const stock = { remaining: 2, usedThisCombat: 0, beltCap: 2 };
 const result = useHealingPotion({ actor: source, stock, distanceFeet: 5, inCombat: true, target: { hp: 0, maxHp: 20, dead: false } }, sequence(2, 4));
 assert.equal(result.amount, 8); assert.equal(result.healing.hp, 8); assert.equal(result.actor.bonusActionAvailable, false);
 assert.equal(result.actor.actionsRemaining, 1); assert.equal(result.actor.slotSpentOnTurn, null);
 assert.deepEqual(result.stock, { remaining: 1, usedThisCombat: 1, beltCap: 2 }); assert.equal(stock.remaining, 2); assert.equal(source.bonusActionAvailable, true);
});

test('Potion validates stock, setting belt cap, reach and incapacitation before consuming dice', () => {
 const base = { actor: actor(), stock: { remaining: 2, usedThisCombat: 0, beltCap: 2 }, distanceFeet: 0, inCombat: true, target: { hp: 1, maxHp: 20, dead: false } };
 for (const patch of [{ stock: { remaining: 0, usedThisCombat: 0, beltCap: 2 } }, { stock: { remaining: 1, usedThisCombat: 2, beltCap: 2 } },
  { distanceFeet: 5.01 }, { actor: { ...actor(), bonusActionAvailable: false } }, { actor: { ...actor(), conditions: ['Unconscious'] as const } }]) {
  assert.throws(() => useHealingPotion({ ...base, ...patch }, sequence()), RangeError);
 }
 assert.doesNotThrow(() => useHealingPotion({ ...base, inCombat: false, stock: { remaining: 1, usedThisCombat: 2, beltCap: 2 } }, sequence(1, 1)));
});

test('Save for half rounds down; Evasion requires DEX half-damage effect and a conscious actor', () => {
 const base = { damage: 15, ability: 'dex' as const, success: true, onSuccess: 'half' as const, evasion: false, conditions: [] };
 assert.equal(resolveSaveDamage(base).damage, 7); assert.equal(resolveSaveDamage({ ...base, success: false }).damage, 15);
 assert.equal(resolveSaveDamage({ ...base, evasion: true }).damage, 0);
 assert.equal(resolveSaveDamage({ ...base, evasion: true, success: false }).damage, 7);
 assert.equal(resolveSaveDamage({ ...base, evasion: true, success: false, conditions: ['Stunned'] }).damage, 15);
 assert.equal(resolveSaveDamage({ ...base, evasion: true, ability: 'con', success: false }).damage, 15);
 assert.equal(resolveSaveDamage({ ...base, evasion: true, onSuccess: 'none', success: false }).damage, 15);
 assert.equal(resolveSaveDamage({ ...base, evasion: true, conditions: ['Restrained'] }).evasionApplies, true);
});

const origin = { x: 0, y: 0, z: 0 }, direction = { x: 1, y: 0, z: 0 }, up = { x: 0, y: 0, z: 1 };
test('Cone follows width equal to axial distance and explicit origin exclusion', () => {
 const area: SpellArea = { shape: 'Cone', origin, direction, length: 15, includeOrigin: false };
 assert.equal(areaContainsPoint(area, { x: 10, y: 5, z: 0 }), true);
 assert.equal(areaContainsPoint(area, { x: 10, y: 5.01, z: 0 }), false);
 assert.equal(areaContainsPoint(area, { x: 16, y: 0, z: 0 }), false);
 assert.equal(areaContainsPoint(area, { x: -1, y: 0, z: 0 }), false);
 assert.equal(areaContainsPoint(area, origin), false); assert.equal(areaContainsPoint({ ...area, includeOrigin: true }, origin), true);
});

test('Cube supports an origin anywhere on its face and a real third dimension', () => {
 const area: SpellArea = { shape: 'Cube', origin, direction, up, size: 10, originFaceOffset: { right: 2, up: 7 }, includeOrigin: false };
 assert.equal(areaContainsPoint(area, { x: 10, y: 8, z: 3 }), true);
 assert.equal(areaContainsPoint(area, { x: 1, y: -2, z: -7 }), true);
 assert.equal(areaContainsPoint(area, { x: 1, y: -2.01, z: 0 }), false);
 assert.equal(areaContainsPoint(area, { x: 1, y: 0, z: 3.01 }), false);
 assert.equal(areaContainsPoint(area, origin), false);
 assert.throws(() => areaContainsPoint({ ...area, originFaceOffset: { right: 11, up: 0 } }, origin), RangeError);
});

test('Cylinder includes its origin and can extend from either top or bottom along its axis', () => {
 const area: SpellArea = { shape: 'Cylinder', origin, direction: { x: 0, y: 0, z: -1 }, radius: 5, height: 20 };
 assert.equal(areaContainsPoint(area, origin), true);
 assert.equal(areaContainsPoint(area, { x: 3, y: 4, z: -20 }), true);
 assert.equal(areaContainsPoint(area, { x: 3, y: 4.01, z: -10 }), false);
 assert.equal(areaContainsPoint(area, { x: 0, y: 0, z: 1 }), false);
});

test('Sphere uses all three dimensions, includes its origin, and exact radius boundary', () => {
 const area: SpellArea = { shape: 'Sphere', origin, radius: 5 };
 assert.equal(areaContainsPoint(area, origin), true); assert.equal(areaContainsPoint(area, { x: 0, y: 3, z: 4 }), true);
 assert.equal(areaContainsPoint(area, { x: 0, y: 3, z: 4.01 }), false);
});

test('Line uses its declared length, width and explicitly adjudicated vertical extent', () => {
 const area: SpellArea = { shape: 'Line', origin, direction, up, length: 30, width: 5, height: 5, includeOrigin: false };
 assert.equal(areaContainsPoint(area, { x: 30, y: 2.5, z: 2.5 }), true);
 assert.equal(areaContainsPoint(area, { x: 30.01, y: 0, z: 0 }), false);
 assert.equal(areaContainsPoint(area, { x: 10, y: 2.51, z: 0 }), false);
 assert.equal(areaContainsPoint(area, { x: 10, y: 0, z: 2.51 }), false);
 assert.equal(areaContainsPoint(area, origin), false);
});

test('Emanation measures from occupied source bounds, excludes origin, and follows movement', () => {
 const area: Extract<SpellArea, { shape: 'Emanation' }> = { shape: 'Emanation', originBounds: { min: origin, max: { x: 10, y: 10, z: 10 } }, radius: 5, includeOrigin: false };
 assert.equal(areaContainsPoint(area, { x: 15, y: 5, z: 5 }), true);
 assert.equal(areaContainsPoint(area, { x: 15.01, y: 5, z: 5 }), false);
 assert.equal(areaContainsPoint(area, { x: 5, y: 5, z: 5 }), false);
 const moved = moveEmanation(area, { min: { x: 20, y: 0, z: 0 }, max: { x: 30, y: 10, z: 10 } });
 assert.equal(areaContainsPoint(moved, { x: 15, y: 5, z: 5 }), true);
 assert.equal(areaContainsPoint(moved, { x: 0, y: 0, z: 0 }), false); assert.equal(area.originBounds.min.x, 0);
});

test('Area target selection requires an unobstructed path and rejects invalid geometry', () => {
 const area: SpellArea = { shape: 'Sphere', origin, radius: 5 };
 assert.equal(areaAffectsPoint(area, { x: 1, y: 0, z: 0 }, () => false), false);
 assert.equal(areaAffectsPoint(area, { x: 1, y: 0, z: 0 }, () => true), true);
 assert.equal(areaAffectsPoint(area, { x: 6, y: 0, z: 0 }, () => { throw new Error('Outside area'); }), false);
 assert.throws(() => areaContainsPoint({ ...area, radius: -1 }, origin), RangeError);
 assert.throws(() => areaContainsPoint({ shape: 'Cone', origin, direction: origin, length: 10, includeOrigin: false }, origin), RangeError);
 assert.throws(() => areaContainsPoint(area, { x: NaN, y: 0, z: 0 }), RangeError);
});

test('Default server RNG produces actual legal healing dice without an injected source', () => {
 const cure = rollHealingSpell('cure-wounds', 9, 3);
 assert.equal(cure.rolls.length, 18); assert.ok(cure.rolls.every(n => Number.isInteger(n) && n >= 1 && n <= 8));
 assert.equal(cure.amount, cure.rolls.reduce((a, b) => a + b, 3));
});

test('own-turn Reaction slot shares the Action and Bonus Action budget in both directions', () => {
 const spent = completeSpellCast(beginSpellCast(actor(), intent()), 'cast1', 'resolved').state;
 const before = structuredClone(spent);
 assert.throws(() => beginSpellCast(spent, intent({ castId: 'shield', cost: 'reaction' })), /one spell slot/);
 assert.deepEqual(spent, before);
 const freeReaction = beginSpellCast(spent, intent({ castId: 'free-shield', cost: 'reaction', payment: { kind: 'slotless' } }));
 assert.equal(completeSpellCast(freeReaction, 'free-shield', 'resolved').state.slotSpentOnTurn, 'round1/target');
 const reaction = completeSpellCast(beginSpellCast(actor(), intent({ cost: 'reaction' })), 'cast1', 'resolved').state;
 for (const cost of ['action', 'bonusAction'] as const) {
  assert.throws(() => beginSpellCast(reaction, intent({ castId: 'second', cost })), /one spell slot/);
  assert.doesNotThrow(() => beginSpellCast(reaction, intent({ castId: 'free', cost, payment: { kind: 'slotless' } })));
 }
});
test('a new global turn resets slot admission but never grants another Reaction', () => {
 const own = completeSpellCast(beginSpellCast(actor(), intent()), 'cast1', 'resolved').state;
 const enemy = completeSpellCast(beginSpellCast(own, intent({ castId: 'shield', turnId: 'round1/enemy', cost: 'reaction', spellLevel: 1, payment: { kind: 'slot', level: 1, pool: 'standard' } })), 'shield', 'resolved').state;
 assert.equal(enemy.reactionAvailable, false); assert.equal(enemy.slotSpentOnTurn, 'round1/enemy');
 assert.throws(() => beginSpellCast(enemy, intent({ castId: 'again', turnId: 'round1/enemy2', cost: 'reaction' })), /No Reaction/);
 assert.doesNotThrow(() => beginSpellCast({ ...enemy, actionsRemaining: 1, reactionAvailable: true }, intent({ castId: 'next-own', turnId: 'round2/target' })));
});
test('a pending cast cannot spoof a new global turn to bypass its slot reservation', () => {
 const pending = beginSpellCast(actor(), intent()); const before = structuredClone(pending);
 assert.throws(() => beginSpellCast(pending, intent({ castId: 'shield', turnId: 'round1/enemy', cost: 'reaction' })), /another turn/);
 assert.deepEqual(pending, before);
});
test('Action Surge is never a spell action source, including slotless casts', () => {
 for (const payment of [{ kind: 'slot', level: 3, pool: 'standard' }, { kind: 'slotless' }] as const) {
  const state = actor(); const before = structuredClone(state);
  assert.throws(() => beginSpellCast(state, intent({ payment, actionSource: 'actionSurge' })), /Action Surge cannot take the Magic/);
  assert.deepEqual(state, before);
 }
 assert.doesNotThrow(() => beginSpellCast(actor(), intent({ actionSource: 'normal' })));
 assert.throws(() => beginSpellCast({ ...actor(), actionsRemaining: 0 }, intent()), /No action/);
});
