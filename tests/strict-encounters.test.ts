import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnEncounter, encounterThresholds, dprToDice, rollDamageAuthentic, lairComponent, legendaryComponent, applyBossPhaseGate, bossPhaseThreshold } from '../packages/rules-engine/encounters.ts';
import type { EncounterDifficulty, PartyGear, DamageDice } from '../packages/rules-engine/encounters.ts';

const script = fileURLToPath(new URL('../.local/v8/scripts/v8_authentic_dnd2024_sim.py', import.meta.url));
const zeroGear = (): PartyGear => ({ uncommon_items: 0, rare_items: 0, wand_items: 0, aura_items: 0 });
const difficulties: EncounterDifficulty[] = ['low', 'moderate', 'high', 'boss'];
const digest = () => createHash('sha256').update(readFileSync(script)).digest('hex');
const python = (operation: string, input: unknown): unknown => {
 const before = digest();
 assert.equal(before, '1f9b7db6f9b042a6f5e51caa08be41bb7b225b21d16e21d74044883a7dcd4039');
 const result = spawnSync('python3', ['-B', '-c', `import dataclasses,json,runpy,sys,types
v=runpy.run_path(sys.argv[1],run_name='v8_reference')
data=json.load(sys.stdin)
${operation}`, script], { input: JSON.stringify(input), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 30000 });
 assert.equal(result.error, undefined); assert.equal(result.status, 0, result.stderr); assert.equal(digest(), before, 'author Python stays unmodified');
 return JSON.parse(result.stdout);
};

test('all spawn branches match unmodified author Python across levels, party sizes, freshness and gear', { skip: existsSync(script) ? false : 'External historic v8 kit not installed' }, () => {
 const cases: { level: number; size: number; diff: EncounterDifficulty; rest: number; gear: PartyGear[] }[] = [];
 for (let level = 1; level <= 20; level++) for (const size of [1, 2, 3, 4, 6]) for (const diff of difficulties) for (const rest of [0, 1, 2, 5]) for (let profile = 0; profile < 4; profile++) {
  const gear = Array.from({ length: size }, (_, index) => profile === 0 ? zeroGear() : profile === 1 ? { uncommon_items: 1, rare_items: 0, wand_items: 1, aura_items: 1 }
   : profile === 2 ? { uncommon_items: index % 2, rare_items: 1, wand_items: 1, aura_items: 1 } : { uncommon_items: 3, rare_items: 4, wand_items: 2, aura_items: 3 });
  cases.push({ level, size, diff, rest, gear });
 }
 const expected = python("print(json.dumps([[dataclasses.asdict(e) for e in v['spawn_encounter'](c['level'],c['size'],c['diff'].capitalize(),c['rest'],[types.SimpleNamespace(**g) for g in c['gear']])] for c in data]))", cases) as unknown[];
 assert.equal(cases.length, 6400);
 cases.forEach((c, index) => assert.deepEqual(spawnEncounter(c.level, c.size, c.diff, c.rest, c.gear), expected[index], JSON.stringify(c)));
});

test('DPR conversion matches Python including halves, L5 spike and both d6/d8 branches', { skip: existsSync(script) ? false : 'External historic v8 kit not installed' }, () => {
 const budgets = [0, 0.1, 1, 3.5, 4, 5, 6, 6.000000001, 6.5, 7, 8, 13, 19.5, 26, 32.5, ...Array.from({ length: 8001 }, (_, i) => i / 8)];
 const expected = python("print(json.dumps([v['dpr_to_dice'](d) for d in data]))", budgets);
 assert.deepEqual(budgets.map(dprToDice), expected);
 assert.deepEqual(dprToDice(6), [1, 6, 2]);
 assert.deepEqual(dprToDice(7), [1, 8, 2]);
 assert.deepEqual(dprToDice(8), [1, 8, 4]);
});

test('explicit budget thresholds retain duo tuning, gear weights, freshness and tier transition', () => {
 const threshold = (level: number, size: number, diff: EncounterDifficulty = 'high', rest = 0) => encounterThresholds(level, size, diff, rest, Array.from({ length: size }, zeroGear));
 assert.equal(threshold(3, 2).partyDprScale, 1.58);
 assert.equal(threshold(3, 3).partyDprScale, 2.3);
 assert.equal(threshold(3, 4).partyDprScale, 2.95);
 assert.equal(threshold(4, 1).tier2Dpr, 0); assert.equal(threshold(5, 1).tier2Dpr, 7.5); assert.equal(threshold(6, 1).tier2Dpr, 1.5);
 assert.equal(threshold(3, 1, 'high', 0).freshnessMultiplier, 1.12);
 assert.equal(threshold(3, 1, 'high', 1).freshnessMultiplier, 1.04);
 assert.equal(threshold(3, 1, 'high', 2).freshnessMultiplier, 0.94);
 assert.equal(threshold(3, 1, 'boss', 1).freshnessMultiplier, 0.98);
 for (const [key, weight] of Object.entries({ uncommon_items: 0.05, rare_items: 0.11, wand_items: 0.06, aura_items: 0.08 })) {
  assert.equal(encounterThresholds(3, 1, 'high', 0, [{ ...zeroGear(), [key]: 1 }]).avgGear, weight);
 }
 assert.equal(encounterThresholds(5, 1, 'boss', 0, [{ uncommon_items: 20, rare_items: 20, wand_items: 20, aura_items: 20 }]).gearMultiplier, 1.48);
 const ordinary = spawnEncounter(1, 1, 'low', 0, [zeroGear()]);
 assert.equal(ordinary.length, 1); assert.equal(ordinary[0].role, 'Standard');
 assert.equal(spawnEncounter(1, 1, 'boss', 0, [zeroGear()]).length, 1);
 for (const diff of ['high', 'boss'] as const) assert.equal(spawnEncounter(2, 1, diff, 0, [zeroGear()])[1].role, 'Minion');
});

test('authentic damage matches Python for identical real die faces, with flat modifier once on crit', { skip: existsSync(script) ? false : 'External historic v8 kit not installed' }, () => {
 const cases = [
  { count: 2, sides: 8, flat: 3, crit: false, faces: [2, 7] },
  { count: 2, sides: 8, flat: 3, crit: true, faces: [2, 7, 1, 8] },
  { count: 1, sides: 6, flat: -20, crit: false, faces: [1] },
  { count: 0, sides: 4, flat: 15, crit: true, faces: [] },
 ];
 const expected = python("out=[]\nfor c in data:\n faces=iter(c['faces'])\n v['random'].randint=lambda low,high: next(faces)\n out.append(v['roll_damage_authentic'](c['count'],c['sides'],c['flat'],c['crit']))\nprint(json.dumps(out))", cases);
 const actual = cases.map(c => { let index = 0; const result = rollDamageAuthentic(c.count, c.sides as DamageDice[1], c.flat, c.crit, (min, max) => {
  assert.equal(min, 1); assert.equal(max, c.sides); return c.faces[index++];
 }); assert.equal(index, c.faces.length); return result; });
 assert.deepEqual(actual, expected); assert.deepEqual(actual, [12, 21, 1, 15]);
});

test('default authentic damage uses secure real dice for all seven polyhedra', () => {
 for (const sides of [4, 6, 8, 10, 12, 20, 100] as const) for (const crit of [false, true]) {
  const result = rollDamageAuthentic(2, sides, 3, crit);
  assert.ok(Number.isInteger(result) && result >= (crit ? 4 : 2) + 3 && result <= (crit ? 4 : 2) * sides + 3);
 }
});

test('lair, legendary component and one-time boss phase threshold retain author formulas', () => {
 assert.deepEqual(lairComponent(3, 2), { initiative: 20, losesTies: true, targetCount: 1, saveAbility: 'dex', saveDC: 14, saveForHalf: true, dice: [1, 6, 2] });
 assert.equal(lairComponent(3, 1).targetCount, 0);
 assert.deepEqual(lairComponent(5, 4).dice, [2, 8, 3]); assert.equal(lairComponent(5, 4).targetCount, 2);
 const boss = spawnEncounter(3, 1, 'boss', 0, [zeroGear()])[0];
 assert.deepEqual(legendaryComponent(boss), { actions: 1, dice: [1, 6, Math.floor(boss.dmg_dice[2] / 2)] });
 assert.equal(bossPhaseThreshold(101), 50);
 const phase = applyBossPhaseGate({ role: 'Boss', max_hp: 101, hp: 80, phase2_triggered: false }, 200);
 assert.deepEqual(phase, { hp: 50, phase2_triggered: true, triggered: true });
 assert.deepEqual(applyBossPhaseGate({ role: 'Boss', max_hp: 101, hp: phase.hp, phase2_triggered: phase.phase2_triggered }, 60), { hp: -10, phase2_triggered: true, triggered: false });
 assert.equal(applyBossPhaseGate({ role: 'Elite', max_hp: 100, hp: 80, phase2_triggered: false }, 60).hp, 20);
});

test('invalid encounter and damage inputs fail before randomness', () => {
 const noRng = () => { assert.fail('Consumed RNG before validation'); };
 for (const target of [NaN, Infinity, -1]) assert.throws(() => dprToDice(target), RangeError);
 for (const [count, sides, flat, crit] of [[-1,6,0,false],[1,7,0,false],[501,8,0,true],[1,8,Infinity,false],[1,8,0,1]] as unknown as [number, DamageDice[1], number, boolean][]) assert.throws(() => rollDamageAuthentic(count, sides, flat, crit, noRng), RangeError);
 assert.throws(() => rollDamageAuthentic(1, 6, 0, false, () => 0), RangeError);
 assert.throws(() => spawnEncounter(0, 1, 'high', 0, [zeroGear()]), RangeError);
 assert.throws(() => spawnEncounter(3, 2, 'high', 0, [zeroGear()]), RangeError);
 assert.throws(() => spawnEncounter(3, 1, 'High' as EncounterDifficulty, 0, [zeroGear()]), RangeError);
 assert.throws(() => spawnEncounter(3, 1, 'high', 0, [{ ...zeroGear(), wand_items: -1 }]), RangeError);
});
