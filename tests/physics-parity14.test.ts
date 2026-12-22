import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as physics from '../engine/world_physics_environment_v14.ts';
import type { CreatureSize, LightLevel, SenseType, MagicZoneType } from '../engine/world_physics_environment_v14.ts';

const source = fileURLToPath(new URL('../scripts/v14_master_dnd2024_world_physics_sim.py', import.meta.url));
const tsSource = fileURLToPath(new URL('../engine/world_physics_environment_v14.ts', import.meta.url));
const pythonSha = '3a60c8171012727bea5b41ecb8c1d2ea12a101c59fe5f2b58fd944e1b5db07f9';
const tsSha = 'dbc57083607e390c7362dff4160e7103a8519fb09ae19f38fc0dfc9ca6e6b2f4';
const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const cases: { operation: string; args: unknown[]; actual: unknown }[] = [];
const add = (operation: string, args: unknown[], actual: unknown) => cases.push({ operation, args, actual });
const flags = [false, true];

// Include odd standing jumps, zero clamping and the high-jump modifier boundary.
for (let score = -2; score <= 34; score++) for (let mod = -6; mod <= 10; mod++) for (const run of flags)
 add('jump', [score, mod, run], physics.computeJumpDistances2024(score, mod, run));
for (let score = 0; score <= 30; score++)
 for (const size of ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'] as CreatureSize[]) {
  const { carryLb: carry, pushDragLiftLb: lift } = physics.computeLiftCapacity2024(score, size, 0);
  for (const load of [0, carry - 0.5, carry, carry + 0.5, lift - 0.5, lift, lift + 0.5])
   add('lift', [score, size, load], physics.computeLiftCapacity2024(score, size, load));
 }
for (const cover of flags) for (let roll = -5; roll <= 35; roll++)
 add('hide', [cover, roll], physics.resolveHideAction2024(cover, roll));
for (const light of ['Bright', 'Dim', 'Darkness'] as LightLevel[])
 for (const sense of ['Normal', 'Darkvision', 'Blindsight', 'Truesight'] as SenseType[])
  for (const range of flags) for (const cover of flags) for (const invisible of flags)
   add('vision', [light, sense, range, cover, invisible], physics.resolveVision2024(light, sense, range, cover, invisible));
for (const damage of [...Array.from({ length: 122 }, (_, n) => n), 0.5, 1.5, 34.5, 35.5])
 for (const reaction of flags) for (const check of [0, 14, 14.999, 15, 15.001, 20, 30])
  add('waterFall', [damage, reaction, check], physics.resolveWaterFallDamage2024(damage, reaction, check));
for (const prone of flags) for (const zeroSpeed of flags) for (const hover of flags)
 add('flyer', [prone, zeroSpeed, hover], physics.doesFlyerFall2024(prone, zeroSpeed, hover));
for (const mode of ['Cold', 'Heat'] as const) for (const hour of [-1, 0, 1, 2, 4, 10, 24, 100]) {
 const dc = physics.resolveExtremeTemperature2024(mode, hour, false, false, 0).saveDc;
 for (const resistance of flags) for (const armor of flags)
  for (const roll of [0, dc - 1, dc - 0.001, dc, dc + 0.001, dc + 1, 100])
   add('temperature', [mode, hour, resistance, armor, roll], physics.resolveExtremeTemperature2024(mode, hour, resistance, armor, roll));
}
for (const wind of flags) for (const rain of flags)
 add('windRain', [wind, rain], physics.resolveWindAndRain2024(wind, rain));
for (const zone of ['Normal', 'DeadMagic', 'WildMagic'] as MagicZoneType[]) for (const slot of flags)
 for (let d20 = 0; d20 <= 21; d20++)
  add('magicZone', [zone, slot, d20], physics.resolveMagicZone2024(zone, slot, d20));
for (const level of [-1, 0, ...Array.from({ length: 20 }, (_, n) => n + 1), 21, 100,
 3.999, 4.001, 9.999, 10.001, 15.999, 16.001])
 add('trap', [level], physics.getTrapSeverityByLevel2024(level));
for (const distance of [0, 0.1, 0.5, 1, 5, 9.5, 10, 30, 100])
 for (const difficult of flags) for (const climb of flags) for (const squeeze of flags)
  add('movement', [distance, difficult, climb, squeeze], physics.computeMovementCostFeet2024(distance, difficult, climb, squeeze));

let reference: unknown[] | undefined;
function expected(): unknown[] {
 if (reference) return reference;
 assert.equal(digest(source), pythonSha, 'pinned author Python before execution');
 assert.equal(digest(tsSource), tsSha, 'pinned actual natively imported TypeScript');
 const result = spawnSync('python3', ['-IB', fileURLToPath(new URL('../scripts/physics-parity14.py', import.meta.url)), source], {
  input: JSON.stringify(cases.map(({ operation, args }) => ({ operation, args }))),
  encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024,
 });
 assert.equal(result.error, undefined, String(result.error));
 assert.equal(result.status, 0, result.stderr);
 assert.equal(digest(source), pythonSha, 'author Python unchanged after execution');
 assert.equal(digest(tsSource), tsSha, 'author TypeScript unchanged after execution');
 const output = JSON.parse(result.stdout) as { sourceSha256: string; results: unknown[] };
 assert.equal(output.sourceSha256, pythonSha);
 assert.equal(output.results.length, cases.length);
 reference = output.results;
 return reference;
}

const groups: [string, number][] = [
 ['jump', 1258], ['lift', 1302], ['hide', 82], ['vision', 96], ['waterFall', 1764],
 ['flyer', 8], ['temperature', 448], ['windRain', 4], ['magicZone', 132], ['trap', 30], ['movement', 72],
];
for (const [operation, expectedCount] of groups)
 test(`v14 actual native TS ↔ pinned author Python: ${operation}`, () => {
  const results = expected(); let count = 0;
  cases.forEach((entry, index) => {
   if (entry.operation !== operation) return;
   assert.deepEqual(entry.actual, results[index], `${operation} ${JSON.stringify(entry.args)}`); count++;
  });
  assert.equal(count, expectedCount, 'retain complete category coverage');
  console.log(`${operation}: ${count} exact author-parity cases`);
 });

test('v14 two TS-only helpers: thin ice and frigid water have no Python function counterparts', () => {
 let iceCount = 0; let waterCount = 0;
 // All attainable 3d10 × 10 lb tolerances, exact equality and either side.
 for (let tolerance = 30; tolerance <= 300; tolerance += 10)
  for (const [offset, breaks] of [[-0.5, false], [0, false], [0.5, true]] as const) {
   assert.equal(physics.resolveThinIce2024(tolerance + offset, tolerance), breaks); iceCount++;
  }
 for (let con = 1; con <= 30; con++) for (const resistance of flags)
  for (const [offset, safe] of [[-0.5, true], [0, true], [0.5, false]] as const) {
   assert.equal(physics.isFrigidWaterSafe2024(con, con + offset, resistance), resistance || safe); waterCount++;
  }
 assert.equal(iceCount, 84); assert.equal(waterCount, 180);
 console.log(`TS-only: ${iceCount} thin-ice + ${waterCount} frigid-water checks; not cross-language evidence`);
});

test('v14 author parity is distinct from doc21 domain completeness and intended behavior', () => {
 assert.equal(Object.keys(physics).length, 13, 'actual reference module exports 13 functions, not 14');
 assert.equal(physics.computeLiftCapacity2024(10, 'Medium', 301).speedCappedTo5Ft, false,
  'shared limitation: loads above push/drag/lift capacity return no 5-ft cap and no cannot-move result');
 assert.equal(physics.resolveWindAndRain2024(true, false).perceptionDisadv, false,
  'wind result has no fog-dispersal or sensory-modality field');
 assert.deepEqual(physics.getTrapSeverityByLevel2024(0), physics.getTrapSeverityByLevel2024(1),
  'shared limitation: out-of-range character levels are silently assigned a tier');
 assert.equal(physics.resolveHideAction2024(true, 15).gainedInvisible, true,
  'helper does not carry observer line-of-sight or Invisible-ending triggers');
 assert.equal(physics.computeMovementCostFeet2024(10, true, true, true), 40,
  'helper reports cost only, without squeezing attack/save effects or movement-budget enforcement');
 console.log(`Total: ${cases.length} exact cross-language comparisons across 11 Python counterparts; 264 TS-only checks across 2 helpers. Doc21 slippery-ice saves, fog dispersal and stateful hazard/reaction application are outside these reference functions; parity is not full rules acceptance.`);
});
