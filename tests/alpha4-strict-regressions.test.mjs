import test from 'node:test';
import assert from 'node:assert/strict';
import * as journey from '../packages/rules-engine/journey.ts';
import * as wp from '../src/world-physics.ts';
import { runTrial } from '../scripts/live-balance.ts';
import * as engine from '../src/game.ts';

test('REG-01 (DMG 2024 Ch. 8): rollBastionEvent2024 maps all 11 d100 bands accurately including 99-100 Treasure', () => {
  assert.equal(typeof journey.rollBastionEvent2024, 'function', 'rollBastionEvent2024 must exist');
  const expected = [
    [1, 'all_is_well', false],
    [50, 'all_is_well', false],
    [51, 'attack', true],
    [55, 'attack', true],
    [56, 'criminal_hireling', false],
    [58, 'criminal_hireling', false],
    [59, 'extraordinary_opportunity', false],
    [63, 'extraordinary_opportunity', false],
    [64, 'friendly_visitors', false],
    [72, 'friendly_visitors', false],
    [73, 'guest', false],
    [76, 'guest', false],
    [77, 'lost_hirelings', false],
    [79, 'lost_hirelings', false],
    [80, 'magical_discovery', false],
    [83, 'magical_discovery', false],
    [84, 'refugees', false],
    [91, 'refugees', false],
    [92, 'request_for_aid', false],
    [98, 'request_for_aid', false],
    [99, 'treasure', false],
    [100, 'treasure', false],
  ];
  for (const [roll, id, requiresDefenderRoll] of expected) {
    const res = journey.rollBastionEvent2024(roll);
    assert.equal(res.roll, roll);
    assert.equal(res.id, id, `d100=${roll} must map to ${id}, got ${res.id}`);
    assert.equal(res.requiresDefenderRoll, requiresDefenderRoll);
  }
  assert.throws(() => journey.rollBastionEvent2024(0));
  assert.throws(() => journey.rollBastionEvent2024(101));
});

test('REG-02 (PHB 2024 p. 376): Breath-holding timer precedes suffocation exhaustion (min 30s = 5 rounds)', () => {
  assert.equal(typeof wp.breathHoldRounds2024, 'function', 'breathHoldRounds2024 must exist');
  assert.equal(wp.breathHoldRounds2024(-2), 5);
  assert.equal(wp.breathHoldRounds2024(-1), 5);
  assert.equal(wp.breathHoldRounds2024(0), 10);
  assert.equal(wp.breathHoldRounds2024(3), 40);
});

test('REG-03 (DMG 2024 Traps): Trap resolution supports per-trap Save ability + Attack + Evasion', () => {
  assert.equal(typeof wp.resolveTrapDefense2024, 'function', 'resolveTrapDefense2024 must exist');
  const evaded = wp.resolveTrapDefense2024({ mode: 'save', saveAbility: 'dex', dcOrAc: 15, rollTotal: 15, rawDamage: 22, evasion: true });
  assert.equal(evaded.damage, 0);
  const evadedFail = wp.resolveTrapDefense2024({ mode: 'save', saveAbility: 'dex', dcOrAc: 15, rollTotal: 10, rawDamage: 22, evasion: true });
  assert.equal(evadedFail.damage, 11);
  const half = wp.resolveTrapDefense2024({ mode: 'save', saveAbility: 'con', dcOrAc: 15, rollTotal: 15, rawDamage: 22 });
  assert.equal(half.damage, 11);
  const miss = wp.resolveTrapDefense2024({ mode: 'attack', dcOrAc: 16, rollTotal: 14, rawDamage: 18 });
  assert.equal(miss.damage, 0);
});

test('REG-04 (PHB 2024 p. 29 / Balance Telemetry): Solo 0-HP stabilization with live enemy counts as lost, NOT diversion', () => {
  const adapter = {
    create: (rng) => {
      const g = engine.createBalanceEncounter('VANGUARD', 1, 'boss', rng);
      return { ...g, stable: true, hero: { ...g.hero, hp: 0 } };
    },
    actions: (g) => engine.legalActions(g),
    act: (g, id, rng) => engine.act(g, id, undefined, rng),
  };
  const trial = runTrial(adapter, 20261223, 'live', 50);
  assert.equal(trial.status, 'lost', `Expected status 'lost' for solo 0-HP stabilization, got '${trial.status}' (${trial.reason})`);
  assert.match(trial.reason ?? '', /Solo defeat/i);
});
