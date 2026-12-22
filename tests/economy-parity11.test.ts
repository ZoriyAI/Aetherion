import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as world from '../engine/world_economy_and_allies_v11.ts';
import type { Attitude, KarmaSource, KarmaState, TravelPace } from '../engine/world_economy_and_allies_v11.ts';

const source = fileURLToPath(new URL('../scripts/v14_master_dnd2024_world_physics_sim.py', import.meta.url));
const tsSource = fileURLToPath(new URL('../engine/world_economy_and_allies_v11.ts', import.meta.url));
const pythonSha = '3a60c8171012727bea5b41ecb8c1d2ea12a101c59fe5f2b58fd944e1b5db07f9';
const tsSha = '8fa5915dae930b803a59bd988a790ba655981e018767fbacd94ac81296ab67fb';
const digest = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const attitudes: Attitude[] = ['Friendly', 'Indifferent', 'Hostile'];
const cases: { operation: string; args: unknown[]; actual: unknown }[] = [];
const add = (operation: string, args: unknown[], actual: unknown) => cases.push({ operation, args, actual });

// Dense small-price grid includes every odd crafted price and integer rounding tie.
for (const basePriceGp of [...Array.from({ length: 129 }, (_, i) => i), 199, 400, 4000, 40000])
 for (const attitude of attitudes) for (const renownRank of [-1, 0, 1, 2, 3, 4, 5])
  for (const haggleSuccess of [false, true]) {
   const input = { basePriceGp, attitude, renownRank, haggleSuccess };
   const args = [basePriceGp, attitude, renownRank, haggleSuccess];
   add('buy', args, world.computeMerchantBuyPrice2024(input));
   for (const isCrafted of [false, true])
    add('sell', [...args, isCrafted], world.computeMerchantSellPrice2024({ ...input, isCrafted }));
  }

for (const currentHour of [0, 23, 24, 25, 47.999999, 48, 48.000001])
 for (const lastHaggleHour of [null, 0, 24, 49]) for (const haggledThisVisit of [false, true])
  for (const npcIntScore of [8, 15, 16, 30]) for (const attitude of attitudes)
   for (const rollTotal of [14, 15, 16, 29, 30, 31])
    add('haggle', [currentHour, lastHaggleHour, haggledThisVisit, npcIntScore, attitude, rollTotal],
     world.attemptInfluenceHaggle2024({ currentHour, lastHaggleHour, haggledThisVisit, npcIntScore, attitude, rollTotal }));

const sources: KarmaSource[] = ['quest_choice', 'minor_charity', 'murder_innocent', 'merchant_theft', 'betray_ally'];
for (const moralKarma of [-100, -99, -35, 0, 19, 20, 99, 100])
 for (const charityKarmaSinceRest of [0, 4, 5, 6]) for (const source of sources)
  for (const rawDelta of [-150, -35, -25, 0, 1, 5, 150]) for (const repeated of [false, true]) {
   const state: KarmaState = { moralKarma, charityKarmaSinceRest, resolvedEncounters: repeated ? ['этап/🐺'] : [], infamyTags: ['INFAMY_MURDER'] };
   const event = { encounterId: 'этап/🐺', source, rawDelta };
   const before = structuredClone(state);
   add('karma', [state, event], world.applyKarmaDelta2024(state, event));
   assert.deepEqual(state, before, 'karma inputs remain immutable');
  }
// Repeated-ID sequences verify persistent tags, cap and true one-shot major events.
let state: KarmaState = { moralKarma: 0, charityKarmaSinceRest: 0, resolvedEncounters: [], infamyTags: [] };
for (let i = 0; i < 60; i++) {
 const event = { encounterId: i < 2 ? 'murder' : 'same-charity', source: (i < 2 ? 'murder_innocent' : 'minor_charity') as KarmaSource, rawDelta: i < 2 ? -35 : 5 };
 const next = world.applyKarmaDelta2024(state, event);
 add('karma', [state, event], next); state = next;
}

for (let size = 0; size <= 80; size++) for (const duplicate of [false, true]) {
 const ids = Array.from({ length: size }, (_, i) => duplicate ? '🐺/same' : `🐺/${i}`);
 add('allies', [ids], world.resolveAllyDeployment2024(ids));
}
for (const currentHour of [0, 23.999999, 24, 24.000001, 48, 144])
 for (const lastLongRestHour of [null, 0, 24, 49]) for (let threatClock = 0; threatClock <= 7; threatClock++)
  add('rest', [currentHour, lastLongRestHour, threatClock], world.attemptLongRest2024({ currentHour, lastLongRestHour, threatClock }));
for (let baseXp = 0; baseXp <= 201; baseXp++) for (const prior of [0, 1, 2, 3, 4, 5, 100])
 add('xp', [baseXp, prior], world.computeRandomEncounterXp2024(baseXp, prior));
for (const str of [1, 10, 20, 30]) for (const gear of [0, 14, 15, 149, 150, 300])
 for (const coins of [0, 1, 49, 50, 51, 7500, 15000])
  add('weight', [str, gear, coins], world.checkEncumbrance2024(str, gear, coins));
for (const passive of [0, 10, 14, 20, 30]) for (const roll of [passive - 1, passive, passive + 1])
 for (const price of [0, 1, 24, 25, 26, 400, 40000])
  add('theft', [roll, passive, price], world.resolveMerchantTheft2024(roll, passive, price));
for (const cursed of [false, true]) for (const remove of [false, true])
 add('curse', [cursed, remove], world.attemptUnattuneItem2024(cursed, remove));
for (const pace of ['Fast', 'Normal', 'Slow'] as TravelPace[])
 add('travel', [pace], world.getTravelPaceRules2024(pace));

let reference: unknown[] | undefined;
function expected(): unknown[] {
 if (reference) return reference;
 assert.equal(cases.length, 25138, 'retain the complete comparison matrix');
 assert.equal(digest(source), pythonSha, 'official Python source pin before execution');
 assert.equal(digest(tsSource), tsSha, 'native TypeScript author source pin');
 const result = spawnSync('python3', ['-IB', fileURLToPath(new URL('../scripts/economy-parity11.py', import.meta.url)), source], {
  input: JSON.stringify(cases.map(({ operation, args }) => ({ operation, args }))),
  encoding: 'utf8', timeout: 30000, maxBuffer: 32 * 1024 * 1024,
 });
 assert.equal(result.error, undefined, String(result.error));
 assert.equal(result.status, 0, result.stderr);
 assert.equal(digest(source), pythonSha, 'Python source unchanged after reference execution');
 assert.equal(digest(tsSource), tsSha, 'TypeScript source unchanged after comparison');
 const output = JSON.parse(result.stdout) as { sourceSha256: string; results: unknown[] };
 assert.equal(output.sourceSha256, pythonSha);
 assert.equal(output.results.length, cases.length);
 reference = output.results;
 return reference;
}

const groups: [string[], number][] = [[['buy', 'sell'], 16758], [['haggle'], 4032], [['karma'], 2300], [['allies'], 162], [['rest'], 192], [['xp'], 1414], [['weight'], 168], [['theft', 'curse', 'travel'], 112]];
for (const [operations, expectedCount] of groups)
 test(`v11 native TS ↔ official Python exact parity: ${operations.join(', ')}`, () => {
  const results = expected(); let count = 0;
  cases.forEach((entry, index) => {
   if (!operations.includes(entry.operation)) return;
   assert.deepEqual(entry.actual, results[index], `${entry.operation} ${JSON.stringify(entry.args)}`); count++;
  });
  assert.equal(count, expectedCount, 'retain category coverage');
  console.log(`${operations.join('/')}: ${count} exact cases`);
 });

test('v11 parity is distinct from shared author rule defects and TS-only atonement behavior', () => {
 const friendly = { attitude: 'Friendly' as const, renownRank: 4, haggleSuccess: true };
 assert.equal(world.computeMerchantBuyPrice2024({ ...friendly, basePriceGp: 1 }), 1);
 assert.equal(world.computeMerchantSellPrice2024({ ...friendly, basePriceGp: 1 }), 1, 'shared rounding defect: zero spread for 1 GP');
 assert.equal(world.computeMerchantSellPrice2024({ ...friendly, basePriceGp: 3, isCrafted: true }), 2, 'shared rounding defect: crafted price exceeds exact 50% ceiling');
 const duplicate = world.resolveAllyDeployment2024(['wolf', 'wolf']);
 assert.equal(duplicate.activeCombatAllyIds[0], duplicate.offFieldSupport[0].id, 'shared defect: same ally can occupy active/support roles');
 const clean: KarmaState = { moralKarma: 0, charityKarmaSinceRest: 0, resolvedEncounters: [], infamyTags: [] };
 const charity = { encounterId: 'same', source: 'minor_charity' as const, rawDelta: 1 };
 assert.equal(world.applyKarmaDelta2024(world.applyKarmaDelta2024(clean, charity), charity).moralKarma, 2, 'charity ID not idempotent; rest cap still applies');
 const infamous = { ...clean, infamyTags: ['INFAMY_MURDER', 'INFAMY_THIEF'] };
 assert.deepEqual(world.clearInfamyViaAtonementQuest2024(infamous, 'INFAMY_MURDER', false), infamous);
 assert.deepEqual(world.clearInfamyViaAtonementQuest2024(infamous, 'INFAMY_MURDER', true).infamyTags, ['INFAMY_THIEF']);
 assert.equal(infamous.infamyTags.length, 2, 'atonement leaves original immutable');
 console.log(`Total cross-language comparisons: ${cases.length}; atonement has no official Python counterpart`);
});
