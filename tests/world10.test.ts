import test from 'node:test';
import assert from 'node:assert/strict';
import { alignmentFromKarma, applyMoralChange, bossPreparationTarget, magicItemPriceGp, merchantAttitude, merchantCheckMode, merchantQuoteGp, readinessGuidance, resolveBarter, resolveTrappedWolf, resolveWorldCheck, trade, triggerReinforcements, type AllyReinforcement, type PriceInput } from '../packages/rules-engine/world10.ts';

const wolf = (): AllyReinforcement => ({ id: 'wolf', name: 'Седой Волк', trigger: 'onPlayerBloodied', hp: 20, ac: 13, atkBonus: 4,
 damageDice: { count: 2, sides: 4, flat: 2 }, specialTrait: 'pack_tactics', usesRemaining: 1 });
const quote = (input: Partial<PriceInput>) => merchantQuoteGp({ baseGp: 400, direction: 'buy', attitude: 'indifferent', blackMarket: false, barterSucceeded: false, composition: 'additive', ...input });

test('v10 permanent and consumable prices use the five specified rarity bands', () => {
 for (const [rarity, price] of [['common',100],['uncommon',400],['rare',4000],['very_rare',40000],['legendary',200000]] as const) {
  assert.equal(magicItemPriceGp(rarity, false), price); assert.equal(magicItemPriceGp(rarity, true), price / 2);
 }
 assert.throws(() => magicItemPriceGp('missing' as 'common', false), /rarity/);
});

test('v10 merchant attitudes use exact karma/renown boundaries and explicit conflict precedence', () => {
 const run = (moralKarma: number, renown = 0, factionConflict = false, conflictPrecedence: 'friendly' | 'hostile' = 'hostile') => merchantAttitude({ moralKarma, renown, factionConflict, conflictPrecedence });
 assert.equal(run(30), 'friendly'); assert.equal(run(29), 'indifferent'); assert.equal(run(-29), 'indifferent'); assert.equal(run(-30), 'hostile');
 assert.equal(run(0, 3), 'friendly'); assert.equal(run(0, 2), 'indifferent'); assert.equal(run(0, 0, true), 'hostile');
 assert.equal(run(-30, 3), 'hostile'); assert.equal(run(-30, 3, false, 'friendly'), 'friendly');
 assert.equal(merchantCheckMode('friendly'), 'advantage'); assert.equal(merchantCheckMode('hostile'), 'disadvantage');
 assert.throws(() => run(101), /range/); assert.throws(() => run(0, 11), /range/);
});

test('v10 merchant discounts, markups, barter resale and explicit composition preserve fractional GP', () => {
 assert.equal(quote({ attitude: 'friendly' }), 360); assert.equal(quote({ attitude: 'hostile' }), 500);
 assert.equal(quote({ blackMarket: true }), 340); assert.equal(quote({ barterSucceeded: true }), 360);
 assert.equal(quote({ attitude: 'friendly', barterSucceeded: true }), 320);
 assert.equal(quote({ attitude: 'friendly', barterSucceeded: true, composition: 'multiplicative' }), 324);
 assert.equal(quote({ direction: 'sell' }), 200);
 assert.equal(quote({ direction: 'sell', barterSucceeded: true }), 220);
 assert.equal(quote({ direction: 'sell', attitude: 'friendly', blackMarket: true }), 200);
 assert.equal(quote({ baseGp: 1, blackMarket: true }), 0.85);
 assert.throws(() => quote({ baseGp: NaN }), /range/);
});

test('v10 authenticated d20 input enforces count, face range, mode and summed modifier', () => {
 assert.deepEqual(resolveWorldCheck({ faces: [2,19], modifier: 3, mode: 'advantage' }), { face: 19, total: 22 });
 assert.equal(resolveWorldCheck({ faces: [2,19], modifier: 3, mode: 'disadvantage' }).total, 5);
 assert.throws(() => resolveWorldCheck({ faces: [20], modifier: 0, mode: 'advantage' }), /number/);
 assert.throws(() => resolveWorldCheck({ faces: [21], modifier: 0, mode: 'normal' }), /range/);
 assert.throws(() => resolveWorldCheck({ faces: [2], modifier: Infinity, mode: 'normal' }), /range/);
});

test('v10 failed barter blocks exactly 24 hours; ties meet DC and natural20 is not automatic skill success', () => {
 const input = { attitude: 'indifferent' as const, intelligence: 16, nowMinutes: 40, blockedUntilMinutes: null, skill: 'persuasion' as const, check: { faces: [12], modifier: 3, mode: 'normal' as const } };
 const failed = resolveBarter(input); assert.equal(failed.status, 'failure'); assert.equal(failed.dc, 16); assert.equal(failed.blockedUntilMinutes, 1480);
 assert.equal(resolveBarter({ ...input, nowMinutes: 1479, blockedUntilMinutes: failed.blockedUntilMinutes }).status, 'blocked');
 assert.equal(resolveBarter({ ...input, nowMinutes: 1480, blockedUntilMinutes: failed.blockedUntilMinutes, check: { ...input.check, modifier: 4 } }).status, 'success');
 assert.equal(resolveBarter({ ...input, intelligence: 30, check: { ...input.check, faces: [20], modifier: 0 } }).status, 'failure');
 assert.equal(resolveBarter({ ...input, intelligence: 3, check: { ...input.check, faces: [15], modifier: 0 } }).status, 'success');
 assert.throws(() => resolveBarter({ ...input, attitude: 'friendly' }), /mode/);
 assert.equal(resolveBarter({ ...input, attitude: 'friendly', check: { faces: [1,12], modifier: 4, mode: 'advantage' } }).status, 'success');
});

test('v10 buying and selling atomically return gold and item balances without mutating inputs', () => {
 const input = Object.freeze({ direction: 'buy' as const, quantity: 2, unitPriceGp: 50, goldGp: 100, stockQuantity: 3, ownedQuantity: 0 });
 const bought = trade(input); assert.deepEqual(bought, { totalGp: 100, goldGp: 0, stockQuantity: 1, ownedQuantity: 2 });
 assert.deepEqual(trade({ ...input, ...bought, direction: 'sell', quantity: 1, unitPriceGp: 25 }), { totalGp: 25, goldGp: 25, stockQuantity: 2, ownedQuantity: 1 });
 assert.throws(() => trade({ ...input, goldGp: 99 }), /gold/); assert.throws(() => trade({ ...input, stockQuantity: 1 }), /quantity/);
 assert.throws(() => trade({ ...input, direction: 'sell' }), /quantity/); assert.throws(() => trade({ ...input, quantity: 0 }), /range/);
 assert.throws(() => trade({ ...input, unitPriceGp: -1 }), /range/);
});

test('v10 alignment covers all nine cells with exact boundaries and changes clamp karma/renown', () => {
 const cells = new Set([-30,0,30].flatMap(m => [-30,0,30].map(o => JSON.stringify(alignmentFromKarma(m,o))))); assert.equal(cells.size, 9);
 assert.deepEqual(alignmentFromKarma(29,-29), { moral: 'neutral', order: 'neutral' });
 const original = { moralKarma: 95, orderKarma: -95, renown: { rangers: 9, guild: 1 } };
 const changed = applyMoralChange(original, { moralDelta: 15, orderDelta: -20, renownDeltas: { rangers: 4, guild: -4 } });
 assert.deepEqual(changed, { moralKarma: 100, orderKarma: -100, renown: { rangers: 10, guild: 0 }, alignment: { moral: 'good', order: 'chaotic' } });
 assert.equal(original.renown.rangers, 9);
 assert.throws(() => applyMoralChange(original, { moralDelta: 0, orderDelta: 0, renownDeltas: { missing: 1 } }), /unknown faction/);
});

test('v10 trapped wolf successful check grants +15 karma, no loot, and one delayed ally', () => {
 const ally = wolf(); const original = JSON.stringify(ally);
 const rescued = resolveTrappedWolf({ status: 'unresolved', moralKarma: 20, ally, choice: { kind: 'help', method: 'check', skill: 'animal_handling', dc: 12, check: { faces: [9], modifier: 3, mode: 'normal' } } });
 assert.equal(rescued.status, 'rescued'); assert.equal(rescued.moralKarma, 35); assert.equal(rescued.goldRewardGp, 0); assert.equal(rescued.potionsSpent, 0);
 assert.equal(rescued.ally!.usesRemaining, 1); assert.deepEqual(rescued.ally!.additionalTriggers, ['onBossPhase2']); assert.equal(JSON.stringify(ally), original);
 assert.throws(() => resolveTrappedWolf({ status: rescued.status, moralKarma: rescued.moralKarma, choice: { kind: 'kill', lootGp: 20 } }), /already resolved/);
});

test('v10 trapped wolf failure grants no reward, potion spends exactly one, and malformed stats fail', () => {
 const input = { status: 'unresolved' as const, moralKarma: 99, ally: wolf() };
 const failed = resolveTrappedWolf({ ...input, choice: { kind: 'help', method: 'check', skill: 'medicine', dc: 12, check: { faces: [8], modifier: 3, mode: 'normal' } } });
 assert.equal(failed.status, 'unresolved'); assert.equal(failed.success, false); assert.equal(failed.moralKarma, 99); assert.equal(failed.ally, null);
 const potion = resolveTrappedWolf({ ...input, choice: { kind: 'help', method: 'potion', availablePotions: 2 } });
 assert.equal(potion.potionsSpent, 1); assert.equal(potion.moralKarma, 100);
 assert.throws(() => resolveTrappedWolf({ ...input, choice: { kind: 'help', method: 'potion', availablePotions: 0 } }), /range/);
 assert.throws(() => resolveTrappedWolf({ ...input, ally: undefined, choice: { kind: 'help', method: 'potion', availablePotions: 1 } }), /statblock/);
 assert.throws(() => resolveTrappedWolf({ ...input, ally: { ...wolf(), usesRemaining: 2 }, choice: { kind: 'help', method: 'potion', availablePotions: 1 } }), /Wolf requires/);
 assert.throws(() => resolveTrappedWolf({ ...input, choice: { kind: 'help', method: 'check', skill: 'animal_handling', dc: 10, check: { faces: [20], modifier: 0, mode: 'normal' } } }), /DC is 12/);
});

test('v10 killing produces only supplied 15..30GP and -20 karma; ignoring is neutral', () => {
 for (const lootGp of [15,30]) {
  const killed = resolveTrappedWolf({ status: 'unresolved', moralKarma: -95, choice: { kind: 'kill', lootGp } });
  assert.equal(killed.goldRewardGp, lootGp); assert.equal(killed.moralDelta, -20); assert.equal(killed.moralKarma, -100); assert.equal(killed.ally, null);
 }
 assert.throws(() => resolveTrappedWolf({ status: 'unresolved', moralKarma: 0, choice: { kind: 'kill', lootGp: 31 } }), /range/);
 const ignored = resolveTrappedWolf({ status: 'unresolved', moralKarma: 7, choice: { kind: 'ignore' } });
 assert.equal(ignored.status, 'ignored'); assert.equal(ignored.moralKarma, 7); assert.equal(ignored.goldRewardGp, 0); assert.equal(ignored.ally, null);
});

test('v10 wolf arrives at <=50%HP or phase2 exactly once across both events', () => {
 const rescued = resolveTrappedWolf({ status: 'unresolved', moralKarma: 0, ally: wolf(), choice: { kind: 'help', method: 'potion', availablePotions: 1 } }).ally!;
 assert.equal(triggerReinforcements([rescued], { type: 'onPlayerBloodied', playerHp: 11, playerMaxHp: 20 }).arrived.length, 0);
 const bloodied = triggerReinforcements([rescued], { type: 'onPlayerBloodied', playerHp: 10, playerMaxHp: 20 });
 assert.equal(bloodied.arrived.length, 1); assert.equal(bloodied.pendingAllies[0].usesRemaining, 0);
 assert.equal(triggerReinforcements(bloodied.pendingAllies, { type: 'onBossPhase2' }).arrived.length, 0);
 assert.equal(triggerReinforcements([rescued], { type: 'onBossPhase2' }).arrived.length, 1);
 assert.equal(triggerReinforcements([rescued], { type: 'onAmbush' }).arrived.length, 0);
 assert.equal(rescued.usesRemaining, 1);
 assert.throws(() => triggerReinforcements([rescued,rescued], { type: 'onBossPhase2' }), /Duplicate/);
 assert.throws(() => triggerReinforcements([rescued], { type: 'onPlayerBloodied' }), /range/);
});

test('v10 readiness guidance uses strict 0.70 and 0.55 thresholds without inventing a score formula', () => {
 assert.deepEqual(readinessGuidance(0.70), { warnBeforeBoss: false, guaranteePreparationInAdjacentNode: false });
 assert.deepEqual(readinessGuidance(0.55), { warnBeforeBoss: true, guaranteePreparationInAdjacentNode: false });
 assert.deepEqual(readinessGuidance(0.549), { warnBeforeBoss: true, guaranteePreparationInAdjacentNode: true });
 assert.throws(() => readinessGuidance(NaN), /range/); assert.throws(() => readinessGuidance(1.1), /range/);
});

test('v10 preparation targets use actual level tiers and preserve unspecified upper bounds', () => {
 for (const [level,tier] of [[1,1],[4,1],[5,2],[10,2],[11,3],[16,3],[17,4],[20,4]]) assert.equal(bossPreparationTarget(level).tier, tier);
 assert.deepEqual(bossPreparationTarget(1).magicItems.uncommon, { minimum: 1, maximum: 2 });
 assert.deepEqual(bossPreparationTarget(5).goldGp, { minimum: 2200, maximum: 6000 });
 assert.deepEqual(bossPreparationTarget(11).consumables, { minimum: 10, maximum: null });
 assert.deepEqual(bossPreparationTarget(20).magicItems.very_rare, { minimum: 2, maximum: null });
 assert.throws(() => bossPreparationTarget(0), /range/); assert.throws(() => bossPreparationTarget(21), /range/);
});
