import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CREATURE_TYPES, MONSTER_SIZES, MOVEMENT_MODES, SuddenEventsEngine, validateMonsterStatblock, validateWildMagicTable, type IMonsterStatblock, type MovementTrap, type WildMagicTable } from '../packages/rules-engine/events.ts';

// Isolated retained rule fixtures; deliberately not a production monster catalog.
type Effect = { rule: string; dice?: { count: number; sides: number } };
function monster(): IMonsterStatblock<Effect> {
 return {
  id: 'fixture-monster', name: 'Rule fixture', source: 'Isolated deterministic timing fixture',
  creatureType: 'Dragon', size: 'Huge', armorClass: 17, maxHitPoints: 100,
  abilities: { str: 20, dex: 12, con: 18, int: 10, wis: 14, cha: 16 },
  savingThrows: { str: 5, dex: 1, con: 7, int: 0, wis: 2, cha: 3 },
  initiativeBonus: 4, speeds: { Walk: 40, Climb: 30, Fly: 80, Swim: 20, Burrow: 10 },
  damageImmunities: [], damageResistances: ['fire'], damageVulnerabilities: [], conditionImmunities: [],
  actions: [
   { id: 'claw', name: 'Claw fixture', effect: { rule: 'attack', dice: { count: 2, sides: 6 } } },
   { id: 'breath', name: 'Breath fixture', effect: { rule: 'save', dice: { count: 6, sides: 6 } }, recharge: { minimum: 5, maximum: 6 } },
   { id: 'lair-ice', name: 'Ice fixture', effect: { rule: 'ice-save' } },
   { id: 'lair-fall', name: 'Fall fixture', effect: { rule: 'fall-save' } },
  ],
  traits: { packTactics: true, magicResistance: { against: 'spells-and-magical-effects' }, undeadFortitude: true },
  multiattack: [{ id: 'two-claws', attacks: [{ actionId: 'claw', count: 2 }] }],
  legendary: { uses: 3, actions: [{ actionId: 'claw', cost: 1, maxUsesPerCycle: 2 }, { actionId: 'breath', cost: 2 }] },
  legendaryResistance: { uses: 3, lairUses: 4 },
  lair: { actions: [{ actionId: 'lair-ice', cannotRepeatConsecutively: true }, { actionId: 'lair-fall', cannotRepeatConsecutively: false }] },
 };
}
function sequence(...values: number[]) {
 const calls: { min: number; max: number }[] = [];
 return { calls, rng: (min: number, max: number) => { calls.push({ min, max }); const value = values.shift(); assert.notEqual(value, undefined, 'unexpected random draw'); return value!; } };
}
const point = (x: number, y = 0, z = 0) => ({ x, y, z });
function trap(id: string, x: number): MovementTrap<Effect> {
 return { id, armed: true, minimum: point(x, -1, -1), maximum: point(x + 1, 1, 1), detectionDC: 15, save: { ability: 'dex', dc: 13 }, effect: { rule: 'trap', dice: { count: 2, sides: 10 } }, singleUse: true, tieOrder: 0 };
}
function fixtureTable(): WildMagicTable<Effect> {
 return { id: 'isolated-d100-fixture', source: 'Synthetic test ranges; not a shipped setting table', entries: [
  { minimum: 1, maximum: 50, effect: { rule: 'fixture-low', dice: { count: 1, sides: 4 } } },
  { minimum: 51, maximum: 100, effect: { rule: 'fixture-high', dice: { count: 1, sides: 12 } } },
 ] };
}

test('all 14 creature types, six sizes and five speed modes are accepted as explicit statblock data', () => {
 assert.equal(CREATURE_TYPES.length, 14); assert.equal(MONSTER_SIZES.length, 6); assert.equal(MOVEMENT_MODES.length, 5);
 for (const creatureType of CREATURE_TYPES) for (const size of MONSTER_SIZES) assert.doesNotThrow(() => validateMonsterStatblock({ ...monster(), creatureType, size }));
 const b = monster(); b.actions[0].effect = undefined as unknown as Effect; assert.throws(() => validateMonsterStatblock(b), /effect data/);
 const c = monster(); c.multiattack![0].attacks[0].actionId = 'missing'; assert.throws(() => validateMonsterStatblock(c), /Unknown action reference/);
 const d = monster(); d.speeds = {}; assert.throws(() => validateMonsterStatblock(d), /explicit movement/);
});

test('ambush surprise requires every threat unnoticed; no surprise skipped turn', () => {
 const e = new SuddenEventsEngine();
 const result = e.ambush([{ id: 'a', stealthTotal: 19 }, { id: 'b', stealthTotal: 14 }], [{ id: 'defender', passivePerception: 15, awareCombatStarting: false }, { id: 'unaware', passivePerception: 10, awareCombatStarting: false }]);
 assert.deepEqual(result, [{ id: 'defender', surprised: false, unnoticedAttackers: ['a'] }, { id: 'unaware', surprised: true, unnoticedAttackers: ['a', 'b'] }]);
});

test('2024 surprised initiative disadvantage and Invisible advantage cancel; explicit monster initiative bonus is used', () => {
 const rolls = sequence(18, 3, 9, 16, 4), e = new SuddenEventsEngine(rolls.rng);
 const p = (id: string, surprised: boolean, invisible: boolean) => ({ id, surprised, invisible, advantage: false, disadvantage: false, tieOrder: 0, initiativeBonus: 4 });
 const result = e.rollInitiative([p('surprised', true, false), p('both', true, true), p('invisible', false, true)]);
 assert.deepEqual(result.rolls.map(r => [r.id, r.face, r.initiative]), [['surprised', 3, 7], ['both', 9, 13], ['invisible', 16, 20]]);
 assert.equal(rolls.calls.length, 5); assert.equal(result.order.length, 3);
});

test('lair is initiative 20 after every creature tied on 20; unresolved player/GM ties are rejected', () => {
 const e = new SuddenEventsEngine();
 const result = e.initiativeOrder([{ id: 'boss', initiative: 23, tieOrder: 0 }, { id: 'a', initiative: 20, tieOrder: 1 }, { id: 'b', initiative: 20, tieOrder: 0 }, { id: 'c', initiative: 19, tieOrder: 0 }], [{ ownerId: 'boss', tieOrder: 0 }]);
 assert.deepEqual(result.map(r => `${r.kind}:${r.id}`), ['creature:boss','creature:b','creature:a','lair:boss','creature:c']);
 assert.throws(() => e.initiativeOrder([{ id: 'a', initiative: 20, tieOrder: 0 }, { id: 'b', initiative: 20, tieOrder: 0 }]), /Unresolved initiative tie/);
});

test('lair requires exact count and completed creature ties, once each round, and respects action repetition', () => {
 const e = new SuddenEventsEngine(), b = monster(), s = e.createMonster(b, true);
 assert.throws(() => e.lairAction(b, s, 'lair-ice', { round: 1, initiativeCount: 19, creatureTiesComplete: true }), /Unavailable lair window/);
 assert.throws(() => e.lairAction(b, s, 'lair-ice', { round: 1, initiativeCount: 20, creatureTiesComplete: false }), /Unavailable lair window/);
 const r = e.lairAction(b, s, 'lair-ice', { round: 1, initiativeCount: 20, creatureTiesComplete: true });
 assert.equal(s.lastLairRound, 0); assert.equal(r.action.effect.rule, 'ice-save');
 assert.throws(() => e.lairAction(b, r.state, 'lair-fall', { round: 1, initiativeCount: 20, creatureTiesComplete: true }), /Unavailable lair window/);
 assert.throws(() => e.lairAction(b, r.state, 'lair-ice', { round: 2, initiativeCount: 20, creatureTiesComplete: true }), /Unavailable lair option/);
 assert.doesNotThrow(() => e.lairAction(b, r.state, 'lair-ice', { round: 3, initiativeCount: 20, creatureTiesComplete: true }));
 assert.doesNotThrow(() => e.lairAction(b, r.state, 'lair-fall', { round: 2, initiativeCount: 20, creatureTiesComplete: true }));
 const incapacitated = { ...s, conditions: ['Stunned' as const] };
 assert.throws(() => e.lairAction(b, incapacitated, 'lair-fall', { round: 1, initiativeCount: 20, creatureTiesComplete: true }), /Unavailable lair window/);
});

test('legendary actions use foreign end-turn windows, budget costs, per-option limit and reset only on owner start', () => {
 const e = new SuddenEventsEngine(), b = monster(); let s = e.createMonster(b, true);
 assert.throws(() => e.legendaryAction(b, s, 'claw', { actorId: b.id, turnOrdinal: 1, phase: 'end-turn' }), /window/);
 s = e.legendaryAction(b, s, 'claw', { actorId: 'hero', turnOrdinal: 1, phase: 'end-turn' }).state;
 assert.equal(s.legendaryRemaining, 2);
 assert.throws(() => e.legendaryAction(b, s, 'claw', { actorId: 'hero', turnOrdinal: 1, phase: 'end-turn' }), /window/);
 s = e.legendaryAction(b, s, 'claw', { actorId: 'ally', turnOrdinal: 2, phase: 'end-turn' }).state;
 assert.throws(() => e.legendaryAction(b, s, 'claw', { actorId: 'hero', turnOrdinal: 3, phase: 'end-turn' }), /option limit/);
 assert.throws(() => e.legendaryAction(b, s, 'breath', { actorId: 'hero', turnOrdinal: 3, phase: 'end-turn' }), /budget/);
 s = e.startTurn(b, s, { actorId: b.id, turnOrdinal: 4 }, false).state;
 assert.equal(s.legendaryRemaining, 3); assert.deepEqual(s.legendaryActionUses, {});
 s = e.legendaryAction(b, s, 'breath', { actorId: 'hero', turnOrdinal: 5, phase: 'end-turn' }).state;
 assert.equal(s.legendaryRemaining, 1); assert.equal(s.rechargeReady.breath, false);
 assert.throws(() => e.startTurn(b, s, { actorId: b.id, turnOrdinal: 4 }, false), /replayed/);
});

test('legendary action is barred while incapacitated, unconscious or dead', () => {
 const e = new SuddenEventsEngine(), b = monster(), s = e.createMonster(b, false);
 for (const condition of ['Incapacitated','Paralyzed','Petrified','Stunned','Unconscious'] as const) assert.throws(() => e.legendaryAction(b, { ...s, conditions: [condition] }, 'claw', { actorId: 'hero', turnOrdinal: 1, phase: 'end-turn' }), /window/);
 assert.throws(() => e.legendaryAction(b, { ...s, hp: 0 }, 'claw', { actorId: 'hero', turnOrdinal: 1, phase: 'end-turn' }), /window/);
});

test('recharge only rolls spent abilities at start of turn: d6 4 fails, 5 and 6 succeed; rests recover uses', () => {
 for (const face of [4,5,6]) {
  const r = sequence(face), e = new SuddenEventsEngine(r.rng), b = monster(); let s = e.createMonster(b, false);
  assert.equal(e.startTurn(b, s, { actorId: b.id, turnOrdinal: 1 }, false).recharge.length, 0);
  s = e.useAction(b, s, 'breath').state;
  assert.throws(() => e.useAction(b, s, 'breath'), /not recharged/);
  const result = e.startTurn(b, s, { actorId: b.id, turnOrdinal: 2 }, false);
  assert.equal(result.state.rechargeReady.breath, face >= 5); assert.deepEqual(r.calls, [{ min: 1, max: 6 }]);
  assert.equal(e.rest(b, s, 'short').rechargeReady.breath, true);
 }
});

test('Legendary Resistance requires owner choice on failed save; rest policy and lair counts come from statblock', () => {
 const e = new SuddenEventsEngine(), b = monster(), s = e.createMonster(b, true);
 assert.equal(s.resistanceRemaining, 4);
 assert.equal(e.legendaryResistance(b, s, { success: true }, true).state.resistanceRemaining, 4);
 assert.equal(e.legendaryResistance(b, s, { success: false }, false).success, false);
 let result = e.legendaryResistance(b, s, { success: false }, true);
 assert.equal(result.success, true); assert.equal(result.state.resistanceRemaining, 3); assert.equal(s.resistanceRemaining, 4);
 result.state.resistanceRemaining = 0;
 assert.throws(() => e.legendaryResistance(b, result.state, { success: false }, true), /No Legendary Resistance/);
 assert.equal(e.rest(b, result.state, 'short').resistanceRemaining, 0);
 assert.equal(e.rest(b, result.state, 'long').resistanceRemaining, 4);
});

test('Multiattack expands exact referenced attacks, tracks recharge and preserves source data', () => {
 const e = new SuddenEventsEngine(), b = monster(), s = e.createMonster(b, false);
 const r = e.multiattack(b, s, 'two-claws'); assert.deepEqual(r.actions.map(a => a.id), ['claw','claw']);
 r.actions[0].effect.rule = 'mutated'; assert.equal(b.actions[0].effect.rule, 'attack');
 assert.throws(() => e.multiattack(b, s, 'unconfigured'), /Unknown Multiattack/);
});

test('Pack Tactics requires a non-incapacitated ally enemy of target within five feet', () => {
 const e = new SuddenEventsEngine(), b = monster();
 const ally = { distanceToTargetFeet: 5, incapacitated: false, enemyOfTarget: true };
 assert.equal(e.packTactics(b, [ally]), true);
 assert.equal(e.packTactics(b, [{ ...ally, distanceToTargetFeet: 5.01 }]), false);
 assert.equal(e.packTactics(b, [{ ...ally, incapacitated: true }]), false);
 assert.equal(e.packTactics(b, [{ ...ally, enemyOfTarget: false }]), false);
 assert.equal(e.packTactics({ ...b, traits: {} }, [ally]), false);
});

test('Magic Resistance applies only to configured spell/magical saves and cancels disadvantage before draws', () => {
 const draws = sequence(2,17,5,6), e = new SuddenEventsEngine(draws.rng), b = monster();
 assert.equal(e.savingThrow(b, 'con', 20, { spell: false, magicalEffect: true, advantage: false, disadvantage: false }).face, 17);
 assert.equal(e.savingThrow(b, 'con', 20, { spell: true, magicalEffect: true, advantage: false, disadvantage: true }).face, 5);
 b.traits.magicResistance = { against: 'spells' };
 assert.equal(e.savingThrow(b, 'con', 20, { spell: false, magicalEffect: true, advantage: false, disadvantage: false }).face, 6);
 assert.equal(draws.calls.length, 4);
});

test('Undead Fortitude CON save DC is 5 plus whole damage; radiant and critical bypass; nat20 not auto-success', () => {
 const draws = sequence(12,20), e = new SuddenEventsEngine(draws.rng), b = monster(), s = { ...e.createMonster(b, false), hp: 0 };
 const damage = { hitPointsBefore: 5, damageTaken: 14, types: ['slashing' as const], critical: false };
 const r = e.afterDamage(b, s, damage); assert.equal(r.fortitude!.dc, 19); assert.equal(r.state.hp, 1);
 assert.equal(e.afterDamage(b, s, { ...damage, types: ['radiant'] }).fortitude, null);
 assert.equal(e.afterDamage(b, s, { ...damage, critical: true }).fortitude, null);
 assert.equal(e.afterDamage(b, s, { ...damage, hitPointsBefore: 0 }).fortitude, null);
 assert.equal(e.afterDamage(b, s, { ...damage, damageTaken: 100 }).state.hp, 0);
 assert.equal(draws.calls.length, 2);
});

test('Regeneration uses statblock HP amount, damage suppression on next turn, zero-HP life rule, and healing prevention', () => {
 const e = new SuddenEventsEngine(), b = monster(); b.traits = { regeneration: { hitPoints: 15, suppressedBy: ['acid','fire'], minimumHitPoints: 0, diesAtZeroWithoutRegeneration: true } };
 const initial = { ...e.createMonster(b, false), hp: 0 };
 assert.equal(e.startTurn(b, initial, { actorId: b.id, turnOrdinal: 1 }, false).state.hp, 15);
 const damaged = e.afterDamage(b, { ...initial, hp: 20 }, { hitPointsBefore: 30, damageTaken: 10, types: ['fire'], critical: false }).state;
 const suppressed = e.startTurn(b, damaged, { actorId: b.id, turnOrdinal: 1 }, false);
 assert.equal(suppressed.state.hp, 20); assert.equal(suppressed.state.regenerationSuppressed, false);
 assert.equal(e.startTurn(b, suppressed.state, { actorId: b.id, turnOrdinal: 2 }, false).state.hp, 35);
 assert.equal(e.startTurn(b, { ...initial, regenerationSuppressed: true }, { actorId: b.id, turnOrdinal: 1 }, false).state.dead, true);
 assert.equal(e.startTurn(b, initial, { actorId: b.id, turnOrdinal: 1 }, true).state.dead, true);
 assert.equal(e.startTurn(b, { ...initial, hp: 98 }, { actorId: b.id, turnOrdinal: 1 }, false).state.hp, 100);
});

test('mid-movement trap crosses full box, stops at earliest intersection, detects via Passive Perception, and rolls immediate save', () => {
 const draws = sequence(8), e = new SuddenEventsEngine(draws.rng), traps = [trap('later', 8), trap('first', 3)];
 const path = [point(0), point(12)]; const r = e.moveUntilTrap(path, traps, 15, { dex: 4, con: 0 });
 assert.equal(r.interrupted, true); assert.deepEqual(r.position, point(3)); assert.deepEqual(r.remaining, [point(3),point(12)]);
 assert.equal(r.trigger!.trapId, 'first'); assert.equal(r.trigger!.detected, true); assert.equal(r.trigger!.save.total, 12); assert.equal(r.trigger!.save.success, false);
 assert.equal(r.traps.find(t => t.id === 'first')!.armed, false); assert.equal(traps[1].armed, true);
 assert.deepEqual(path, [point(0),point(12)]); assert.deepEqual(draws.calls, [{ min: 1, max: 20 }]);
});

test('trap polyline and reverse crossing work; disarmed, outside, and already-inside segments do not trigger', () => {
 const draws = sequence(20, 12), e = new SuddenEventsEngine(draws.rng), t = trap('turn', 3);
 assert.equal(e.moveUntilTrap([point(0,4),point(6,4),point(6),point(0)], [t], 10, { dex: 1, con: 2 }).trigger!.save.success, true);
 assert.equal(e.moveUntilTrap([point(10),point(0)], [t], 10, { dex: 1, con: 2 }).position.x, 4);
 assert.equal(e.moveUntilTrap([point(3.5),point(10)], [t], 10, { dex: 1, con: 2 }).interrupted, false);
 assert.equal(e.moveUntilTrap([point(0),point(10)], [{ ...t, armed: false }], 10, { dex: 1, con: 2 }).interrupted, false);
 assert.equal(e.moveUntilTrap([point(0,2),point(10,2)], [t], 10, { dex: 1, con: 2 }).interrupted, false);
 assert.equal(draws.calls.length, 2);
});

test('Wild Magic rejects missing, incomplete, overlapping, or effectless data before drawing RNG', () => {
 const draws = sequence(), e = new SuddenEventsEngine(draws.rng);
 assert.throws(() => e.wildMagic(true, undefined as unknown as WildMagicTable<Effect>, e => e), /actual complete/);
 const table = fixtureTable(); table.entries.pop(); assert.throws(() => validateWildMagicTable(table), /every d100/);
 const overlap = fixtureTable(); overlap.entries[1].minimum = 50; assert.throws(() => validateWildMagicTable(overlap), /Overlapping/);
 const noEffect = fixtureTable(); noEffect.entries[0].effect = null as unknown as Effect; assert.throws(() => validateWildMagicTable(noEffect), /effect data/);
 assert.equal(draws.calls.length, 0);
});

test('Wild Magic unstable cast uses d20 trigger 1 then actual d100, including 1/50/51/100 boundaries, and executes resolver', () => {
 for (const percentile of [1,50,51,100]) {
  const draws = sequence(1,percentile,4), e = new SuddenEventsEngine(draws.rng);
  const r = e.wildMagic(true, fixtureTable(), (effect, rng) => ({ rule: effect.rule, rolled: rng(1, effect.dice!.sides) }));
  assert.equal(r.triggered, true); assert.equal(r.percentile, percentile); assert.equal(r.result!.rule, percentile <= 50 ? 'fixture-low' : 'fixture-high');
  assert.equal(r.result!.rolled, 4); assert.deepEqual(draws.calls.slice(0,2), [{ min: 1,max: 20 }, { min: 1,max: 100 }]);
 }
 const draws = sequence(2), e = new SuddenEventsEngine(draws.rng);
 assert.equal(e.wildMagic(false, fixtureTable(), e => e).triggerFace, null);
 assert.equal(e.wildMagic(true, fixtureTable(), e => e).triggered, false); assert.equal(draws.calls.length, 1);
});

test('threat-clock milestones wait until round3, include crossed segments and never duplicate reinforcement effects', () => {
 const e = new SuddenEventsEngine();
 const initial = { id: 'clock', filled: 0, segments: 4, milestones: [{ segment: 2, effect: { rule: 'reinforce' } }, { segment: 4, effect: { rule: 'environment' } }], firedSegments: [] };
 const early = e.advanceThreatClock(initial, 1, 3); assert.equal(early.events.length, 0); assert.equal(initial.filled, 0);
 const pending = e.advanceThreatClock(early.clock, 3, 0); assert.deepEqual(pending.events.map(e => e.effect.rule), ['reinforce']);
 const final = e.advanceThreatClock(pending.clock, 4, 8); assert.equal(final.clock.filled, 4); assert.deepEqual(final.events.map(e => e.effect.rule), ['environment']);
 assert.equal(e.advanceThreatClock(final.clock, 4, 0).events.length, 0);
});

test('secure default RNG stays within actual d20 bounds and invalid injected random values fail explicitly', () => {
 const e = new SuddenEventsEngine();
 const r = e.rollInitiative([{ id: 'one', initiativeBonus: 0, tieOrder: 0, surprised: false, invisible: false, advantage: false, disadvantage: false }]);
 assert.ok(r.rolls[0].face >= 1 && r.rolls[0].face <= 20);
 const invalid = new SuddenEventsEngine(() => 21);
 assert.throws(() => invalid.rollInitiative([{ id: 'bad', initiativeBonus: 0, tieOrder: 0, surprised: false, invisible: false, advantage: false, disadvantage: false }]), /RNG result/);
});

test('equal injected sequences produce byte-identical serialized multi-event outcomes across initialization and transitions', () => {
 function run() {
  const draws = sequence(12,7,1,99,5), e = new SuddenEventsEngine(draws.rng), b = monster();
  const order = e.rollInitiative([{ id: b.id, initiativeBonus: b.initiativeBonus, tieOrder: 0, surprised: true, invisible: false, advantage: false, disadvantage: false }]);
  const surge = e.wildMagic(true, fixtureTable(), effect => effect.rule);
  const spent = e.useAction(b, e.createMonster(b, true), 'breath');
  return JSON.stringify({ order, surge, recharge: e.startTurn(b, spent.state, { actorId: b.id, turnOrdinal: 1 }, false) });
 }
 assert.equal(run(), run());
});


test('simultaneous traps are retained as ordered pending triggers before resuming movement', () => {
 const draws = sequence(10,20), e = new SuddenEventsEngine(draws.rng);
 const a = trap('a', 3), b = { ...trap('b', 3), tieOrder: 1 };
 const result = e.moveUntilTrap([point(0),point(8)], [b,a], 10, { dex: 3, con: 2 });
 assert.equal(result.trigger!.trapId, 'a'); assert.deepEqual(result.pendingAtPosition.map(t => t.id), ['b']);
 const second = e.resolveTrap(result.pendingAtPosition[0], 10, { dex: 3, con: 2 });
 assert.equal(second.trigger.trapId, 'b'); assert.equal(second.trigger.save.face, 20); assert.equal(second.trap.armed, false);
 assert.equal(draws.calls.length, 2);
});


test('ambush ties notice the hidden creature and an already-aware defender is never surprised', () => {
 const e = new SuddenEventsEngine();
 assert.equal(e.ambush([{ id: 'attacker', stealthTotal: 15 }], [{ id: 'defender', passivePerception: 15, awareCombatStarting: false }])[0].surprised, false);
 assert.equal(e.ambush([{ id: 'attacker', stealthTotal: 25 }], [{ id: 'defender', passivePerception: 10, awareCombatStarting: true }])[0].surprised, false);
});
