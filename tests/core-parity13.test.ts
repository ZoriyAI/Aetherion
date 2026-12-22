import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as core from '../engine/dnd2024_core_mechanics_v13.ts';
import type { WeaponMasteryType, ObjectMaterial, ObjectSize, DamageType, CoverType } from '../engine/dnd2024_core_mechanics_v13.ts';

const source = fileURLToPath(new URL('../scripts/v14_master_dnd2024_world_physics_sim.py', import.meta.url));
const tsSource = fileURLToPath(new URL('../engine/dnd2024_core_mechanics_v13.ts', import.meta.url));
const pythonSha = '3a60c8171012727bea5b41ecb8c1d2ea12a101c59fe5f2b58fd944e1b5db07f9';
const tsSha = 'e40f3aec92a8bd032160d4c728560cd3ec7588f79bb79c25dcc5525fa7c82432';
const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const cases: { operation: string; args: unknown[]; actual: unknown }[] = [];
const add = (operation: string, args: unknown[], actual: unknown) => cases.push({ operation, args, actual });
const masteries: WeaponMasteryType[] = ['Cleave', 'Graze', 'Nick', 'Push', 'Sap', 'Slow', 'Topple', 'Vex'];
const damageTypes: DamageType[] = ['Acid', 'Bludgeoning', 'Cold', 'Fire', 'Force', 'Lightning', 'Necrotic', 'Piercing', 'Poison', 'Psychic', 'Radiant', 'Slashing', 'Thunder'];

for (const mastery of masteries) for (const hit of [false, true]) for (const dealtDamage of [false, true])
 for (const abilityMod of [-1, 0, 4]) for (const proficiencyBonus of [2, 3, 6])
  for (let targetSizeRank = 0; targetSizeRank <= 5; targetSizeRank++) for (const usedMasteryOnceThisTurn of [false, true]) {
   const input = { mastery, hit, dealtDamage, abilityMod, proficiencyBonus, targetSizeRank, usedMasteryOnceThisTurn };
   add('mastery', [input], core.resolveWeaponMastery2024(input));
  }
for (const mod of [-1, 0, 4]) for (const pb of [2, 3, 6]) for (let attacker = 0; attacker <= 5; attacker++)
 for (let target = 0; target <= 5; target++) for (const save of [8 + mod + pb - 1, 8 + mod + pb, 8 + mod + pb + 1])
  add('grapple', [mod, pb, attacker, target, save], core.resolveGrappleOrShove2024(mod, pb, attacker, target, save));
for (const dc of [1, 10, 16, 20]) for (const save of [dc - 1, dc, dc + 1])
 add('counterspell', [dc, save], core.resolveCounterspell2024(dc, save));
for (const already of [false, true]) add('inspiration', [already], core.resolveHeroicInspirationGain2024(already));
for (const material of ['Cloth', 'Crystal', 'Wood', 'Stone', 'Iron', 'Mithral', 'Adamantine'] as ObjectMaterial[])
 for (const size of ['Tiny', 'Small', 'Medium', 'Large'] as ObjectSize[]) for (const resilient of [false, true])
  for (const damageType of damageTypes) for (const damageThreshold of [0, 3, 15])
   for (const rawDamage of [0, 1, 2, 3, 4, 5, 10, 14, 15, 16, 18, 26, 27, 28, 50]) {
    const input = { material, size, resilient, damageThreshold, rawDamage, damageType };
    const before = structuredClone(input);
    add('object', [input], core.resolveObjectDamage2024(input));
    assert.deepEqual(input, before, 'object calculation does not mutate its input');
   }
for (const cover of ['None', 'Half', 'ThreeQuarters', 'Total'] as CoverType[])
 add('cover', [cover], core.getCoverBonus2024(cover));
for (const feet of [0, 1, 9, 9.999, 10, 10.001, 19, 19.999, 20, 199, 199.999, 200, 201, 300, 500])
 add('falling', [feet], core.getFallingDamageDiceCount2024(feet));
for (const isRanged of [false, true]) for (const isLongRange of [false, true])
 for (const hasSwimSpeed of [false, true]) for (const damageType of damageTypes) {
  const input = { isRanged, isLongRange, hasSwimSpeed, damageType };
  add('underwater', [input], core.resolveUnderwaterAttack2024(input));
 }
for (let exhaustion = 0; exhaustion <= 6; exhaustion++)
 add('suffocation', [exhaustion], core.resolveSuffocationTick2024(exhaustion));
for (let fullCasterLevels = 0; fullCasterLevels <= 23; fullCasterLevels++)
 for (let halfCasterLevels = 0; halfCasterLevels <= 6; halfCasterLevels++)
  for (let thirdCasterLevels = 0; thirdCasterLevels <= 6; thirdCasterLevels++) for (const extraAttackSources of [0, 1, 3]) {
   const input = { fullCasterLevels, halfCasterLevels, thirdCasterLevels, extraAttackSources };
   add('multiclass', [input], core.computeMulticlass2024(input));
  }
for (const charges of [0, 1, 2, 50]) for (let d20 = 1; d20 <= 20; d20++)
 add('charge', [charges, d20], core.resolveMagicItemLastCharge2024(charges, d20));

let reference: unknown[] | undefined;
function expected(): unknown[] {
 if (reference) return reference;
 assert.equal(digest(source), pythonSha, 'pinned author Python before execution');
 assert.equal(digest(tsSource), tsSha, 'pinned actual imported TypeScript');
 const result = spawnSync('python3', ['-IB', fileURLToPath(new URL('../scripts/core-parity13.py', import.meta.url)), source], {
  input: JSON.stringify(cases.map(({ operation, args }) => ({ operation, args }))),
  encoding: 'utf8', timeout: 30000, maxBuffer: 32 * 1024 * 1024,
 });
 assert.equal(result.error, undefined, String(result.error));
 assert.equal(result.status, 0, result.stderr);
 assert.equal(digest(source), pythonSha, 'author Python unchanged');
 assert.equal(digest(tsSource), tsSha, 'author TypeScript unchanged');
 const output = JSON.parse(result.stdout) as { sourceSha256: string; results: unknown[] };
 assert.equal(output.sourceSha256, pythonSha);
 assert.equal(output.results.length, cases.length);
 reference = output.results;
 return reference;
}

const groups: [string, number][] = [['mastery', 3456], ['grapple', 972], ['counterspell', 12], ['inspiration', 2], ['object', 32760], ['cover', 4], ['falling', 15], ['underwater', 104], ['suffocation', 7], ['multiclass', 3528], ['charge', 80]];
for (const [operation, expectedCount] of groups)
 test(`v13 actual native TS ↔ pinned author Python: ${operation}`, () => {
  const results = expected(); let count = 0;
  cases.forEach((entry, index) => {
   if (entry.operation !== operation) return;
   assert.deepEqual(entry.actual, results[index], `${operation} ${JSON.stringify(entry.args)}`); count++;
  });
  assert.equal(count, expectedCount, 'retain complete category coverage');
  console.log(`${operation}: ${count} exact author-parity cases`);
 });

test('v13 TS-only tool/skill synergy has no author Python counterpart', () => {
 for (const skill of [false, true]) for (const tool of [false, true])
  assert.equal(core.hasToolSkillAdvantage2024(skill, tool), skill && tool);
});

test('v13 author parity is distinct from doc20 raw-threshold discrepancy and domain completeness', () => {
 const cloth = { material: 'Cloth' as const, size: 'Small' as const, resilient: false, damageThreshold: 3, rawDamage: 2, damageType: 'Fire' as const };
 assert.equal(core.resolveObjectDamage2024(cloth).finalDamage, 4,
  'shared author discrepancy: doc20 says rawDamage below threshold is ignored; both implementations double first');
 const wood = { ...cloth, material: 'Wood' as const, damageThreshold: 0, damageType: 'Bludgeoning' as const };
 assert.equal(core.resolveObjectDamage2024(wood).destroyed, false);
 assert.equal(core.resolveObjectDamage2024(wood).destroyed, false,
  'stateless helper cannot accumulate two 2-damage hits against 3 HP');
 const attack = { mastery: 'Cleave' as const, hit: true, dealtDamage: true, abilityMod: 4, proficiencyBonus: 3, targetSizeRank: 2, usedMasteryOnceThisTurn: false };
 assert.equal(core.resolveWeaponMastery2024(attack).extraAttackAllowed, true,
  'Cleave signature carries no second-target distance, reach or damage-modifier enforcement');
 assert.equal(core.resolveWeaponMastery2024({ ...attack, mastery: 'Topple' }).toppleConSaveDc, 15,
  'Topple exposes DC only; no CON save resolution or Prone state application');
 const slots = core.computeMulticlass2024({ fullCasterLevels: 8, halfCasterLevels: 0, thirdCasterLevels: 0, extraAttackSources: 2 });
 slots.spellSlots[0] = 999;
 assert.equal(core.computeMulticlass2024({ fullCasterLevels: 8, halfCasterLevels: 0, thirdCasterLevels: 0, extraAttackSources: 2 }).spellSlots[0], 4,
  'slot-table result is copied');
 console.log(`Total: ${cases.length} exact cross-language comparisons; 4 TS-only synergy cases. Domain limitations are retained evidence, not fidelity acceptance.`);
});
