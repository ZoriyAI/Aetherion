import test from 'node:test';
import assert from 'node:assert/strict';
import { act, createBalanceEncounter, legalActions } from '../src/game.ts';
import { computeMulticlass2024 } from '../engine/dnd2024_core_mechanics_v13.ts';
import { spellSlotsFor } from '../src/classes.ts';

const fixedRng = (val: number) => (min: number, max: number) => Math.max(min, Math.min(max, val));

test('BUG-001 (P1): Unconscious hero at 0 HP (phase=death) must NOT be able to drink a potion themselves (PHB 2024 Incapacitated)', () => {
  const g = createBalanceEncounter('STRIKER', 1, 'moderate', fixedRng(10));
  g.phase = 'death';
  g.hero.hp = 0;
  g.hero.conditions = ['Unconscious', 'Incapacitated', 'Prone'];
  g.inventory.potion = 1;
  const ids = legalActions(g).map(a => a.id);
  assert.equal(ids.includes('potion'), false, `Unconscious hero should not have 'potion' in legalActions: ${ids.join(', ')}`);
});

test('BUG-002 (P1): Death save lastRoll.success must account for PHB 2024 exhaustion penalty (-2/level)', () => {
  const g = createBalanceEncounter('STRIKER', 1, 'moderate', fixedRng(10));
  g.phase = 'death';
  g.hero.hp = 0;
  g.hero.exhaustion = 2; // -4 penalty: natural 10 -> effective 6 (< 10 = FAIL)
  let next = act(g, 'death-save', undefined, fixedRng(10));
  if (next.pending) next = act(next, 'roll', undefined, fixedRng(10));
  assert.equal(next.death.failure, 1, 'Exhaustion -4 should cause natural 10 to fail death save');
  assert.equal(next.lastRoll?.success, false, 'lastRoll.success must match actual failed death save (false, not true)');
});

test('BUG-003 (P1): combat-influence (CHA DC 14) must NOT stun a Boss and skip its entire turn', () => {
  const g = createBalanceEncounter('SUPPORT', 5, 'boss', fixedRng(10));
  let next = act(g, 'combat-influence', undefined, fixedRng(20));
  if (next.pending) next = act(next, 'roll', undefined, fixedRng(20));
  const stunnedLog = next.chronicle.some(line => /stunned|ошеломл|пропускает ход|loses its turn|не может действовать/i.test(line));
  assert.equal(stunnedLog, false, `Boss should not be stunned by DC 14 Influence check; chronicle: ${next.chronicle.slice(-2).join(' | ')}`);
});

test('BUG-004 (P1 / Kit v14): D&D 2024 Multiclass half-casters (Paladin/Ranger) round UP (Paladin 5 / Sorcerer 3 = CL 6)', () => {
  const mc = computeMulticlass2024({ fullCasterLevels: 3, halfCasterLevels: 5, thirdCasterLevels: 0, extraAttackSources: 1 });
  assert.equal(mc.effectiveCasterLevel, 6, `Expected CL 6 (3 + ceil(5/2)), got ${mc.effectiveCasterLevel}`);
  const slots = spellSlotsFor([
    { classId: 'paladin', level: 5, subclassId: 'devotion' },
    { classId: 'sorcerer', level: 3, subclassId: 'draconic' }
  ]);
  assert.equal(slots.casterLevel, 6);
  assert.deepEqual(slots.standardMax.slice(0, 3), [4, 3, 3]);
});
