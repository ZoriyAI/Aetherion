/** v6 world API verification; setting-specific DCs/thresholds are explicit fixtures. */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as world from '../src/world-physics.ts';
const maximum: world.WorldRng = (_min, max) => max;
const noRoll: world.WorldRng = () => { throw new Error('Unexpected random draw'); };
const earth = world.createWorldPhysicsProfile();
test('profile aliases cover all damage identities and clone external data', () => {
 assert.equal(Object.keys(earth.damageTypeAliases).length, 13);
 const zones: world.ZoneModifier[] = ['emp_antimagic'];
 const profile = world.createWorldPhysicsProfile({ gravityG: 0.5, zoneModifiers: zones });
 zones.push('vacuum'); assert.deepEqual(profile.zoneModifiers, ['emp_antimagic']);
 assert.throws(() => world.createWorldPhysicsProfile({ gravityG: NaN }), RangeError);
 assert.throws(() => world.createWorldPhysicsProfile({ gravityG: -1 }), RangeError);
});
test('cold/wet freezes terrain; failed CON slows until next turn; no invented DC', () => {
 const failed = world.resolveElementalInteraction(earth, { damageType: 'cold', wet: true, coldSaveDC: 12, conSaveTotal: 11 });
 assert.equal(failed.difficultTerrain, true); assert.equal(failed.speedPenaltyFeet, 10);
 assert.equal(failed.speedPenaltyDuration, 'until-end-of-next-turn');
 assert.equal(world.resolveElementalInteraction(earth, { damageType: 'cold', onWater: true, coldSaveDC: 12, conSaveTotal: 12 }).speedPenaltyFeet, 0);
 assert.deepEqual(world.resolveElementalInteraction(earth, { damageType: 'cold', wet: true }).saveRequired, { ability: 'con', dc: null });
 assert.equal(world.resolveElementalInteraction(earth, { damageType: 'cold' }).difficultTerrain, false);
});
test('lightning conductors grant one d4 or alternate advantage in metal on water', () => {
 for (const conductor of [{ wet: true }, { onWater: true }, { metalArmor: true }]) {
  const result = world.resolveElementalInteraction(earth, { damageType: 'lightning', ...conductor });
  assert.deepEqual(result.extraDamageDice, [{ count: 1, faces: 4, type: 'lightning' }]);
 }
 const result = world.resolveElementalInteraction(earth, { damageType: 'lightning', wet: true, metalArmor: true, onWater: true, lightningMode: 'advantage' });
 assert.equal(result.attackAdvantage, true); assert.equal(result.extraDamageDice.length, 0);
 assert.equal(world.resolveElementalInteraction(earth, { damageType: 'lightning', metalArmor: true, lightningMode: 'advantage' }).attackAdvantage, false);
});
test('fuel ignites and deals d4 at turn start until an available Action extinguishes', () => {
 for (const fuel of [{ oil: true }, { gas: true }, { dryWood: true }]) assert.equal(world.resolveElementalInteraction(earth, { damageType: 'fire', ...fuel }).ignites, true);
 assert.deepEqual(world.burningStartOfTurn(true, maximum), { damage: 4, type: 'fire' });
 assert.equal(world.burningStartOfTurn(false, noRoll).damage, 0);
 assert.throws(() => world.extinguishBurning(true, false));
 assert.deepEqual(world.extinguishBurning(true, true), { burning: false, actionSpent: true });
 assert.equal(world.extinguishBurning(false, true).actionSpent, false);
 const disabled = world.createWorldPhysicsProfile({ elementalInteractions: [] });
 assert.equal(world.resolveElementalInteraction(disabled, { damageType: 'fire', oil: true }).ignites, false);
});
test('zero gravity doubles Push/Force/Thunder until DC12 anchor and prevents falls', () => {
 const zero = world.createWorldPhysicsProfile({ gravityG: 0 });
 for (const kind of ['push', 'force', 'thunder'] as const) {
  assert.equal(world.resolvePush(zero, { kind }).distanceFeet, 20);
  assert.equal(world.resolvePush(zero, { kind, acrobaticsTotal: 11 }).drifting, true);
  assert.equal(world.resolvePush(zero, { kind, acrobaticsTotal: 12 }).distanceFeet, 10);
 }
 assert.deepEqual(world.resolveFalling(zero, 300, noRoll), { dice: 0, damage: 0, type: 'bludgeoning', prone: false });
 assert.equal(world.resolvePush(earth, { kind: 'push' }).distanceFeet, 10);
});
test('falling caps dice before high gravity multiplier, rounds down, and causes prone only on damage', () => {
 const high = world.createWorldPhysicsProfile({ gravityG: 1.5 });
 assert.deepEqual(world.resolveFalling(earth, 9, noRoll), { dice: 0, damage: 0, type: 'bludgeoning', prone: false });
 assert.equal(world.resolveFalling(earth, 300, maximum).damage, 120);
 assert.equal(world.resolveFalling(high, 300, maximum).damage, 180);
 assert.equal(world.resolveFalling(high, 10, () => 1).damage, 1);
 assert.equal(world.resolveFalling(earth, 10, maximum).prone, true);
 assert.equal(world.jumpDistance(high, 20), 10); assert.equal(world.jumpDistance(earth, 20), 20);
 assert.throws(() => world.resolveFalling(earth, 10, () => 7), RangeError);
 assert.throws(() => world.resolveFalling(earth, -1, maximum), RangeError);
});
test('EMP blocks slots and both charges, keeps kinetic; zones expose hazards and surge', () => {
 const profile = world.createWorldPhysicsProfile({ zoneModifiers: ['emp_antimagic', 'vacuum', 'toxic_fog', 'wild_magic_surge'] });
 for (const resource of ['spell-slot', 'magic-charge', 'cyber-charge'] as const) assert.equal(world.canSpendWorldResource(profile, resource), false);
 assert.equal(world.canSpendWorldResource(profile, 'kinetic'), true);
 assert.equal(world.canSpendWorldResource(earth, 'spell-slot'), true);
 assert.deepEqual(world.zoneEffects(profile), { resourceSpendingBlocked: true, hazards: ['suffocation', 'toxic-fog'], wildMagicSurge: true });
});
test('cover grants both AC and DEX saves while total cover blocks direct targeting', () => {
 assert.deepEqual(world.coverEffects('half'), { armorClassBonus: 2, dexteritySaveBonus: 2, directlyTargetable: true });
 assert.deepEqual(world.coverEffects('three-quarters'), { armorClassBonus: 5, dexteritySaveBonus: 5, directlyTargetable: true });
 assert.equal(world.coverEffects('total').directlyTargetable, false);
 assert.equal(world.coverEffects('none').armorClassBonus, 0);
});
const trap: world.WorldTrap = { id: 'wire', severity: 'deadly', detectDC: 14, disarmDC: 15, trigger: 'step', resets: false, armed: true, detected: false, damageDice: 4, disarmSkills: ['thieves-tools', 'tech'] };
test('trap detection and disarm respect thresholds, tools and armed state without input mutation', () => {
 assert.equal(world.detectTrap(trap, 13).detected, false);
 const seen = world.detectTrap(trap, 14); assert.equal(seen.detected, true); assert.equal(trap.detected, false);
 assert.equal(world.disarmTrap(trap, 'tech', 20).attempted, false);
 assert.equal(world.disarmTrap(seen, 'arcana', 20).attempted, false);
 assert.equal(world.disarmTrap(seen, 'tech', 14).trap.armed, true);
 const result = world.disarmTrap(seen, 'tech', 15); assert.equal(result.success, true); assert.equal(result.trap.armed, false);
 assert.equal(world.triggerTrap(result.trap, 'step', noRoll).triggered, false);
});
test('matching trap trigger deals tier dice once or resets; nuisance supports status only', () => {
 assert.equal(world.triggerTrap(trap, 'touch', noRoll).damage, 0);
 const triggered = world.triggerTrap(trap, 'step', maximum); assert.equal(triggered.damage, 40); assert.equal(triggered.trap.armed, false);
 assert.equal(world.triggerTrap(triggered.trap, 'step', noRoll).triggered, false);
 assert.equal(world.triggerTrap({ ...trap, resets: true }, 'step', maximum).trap.armed, true);
 const nuisance = { ...trap, severity: 'nuisance' as const, damageDice: 0, status: 'Prone' };
 assert.equal(world.triggerTrap(nuisance, 'step', noRoll).status, 'Prone');
 assert.throws(() => world.triggerTrap({ ...trap, damageDice: 5 }, 'step', maximum));
});
test('hazards apply exhaustion only on failed nonimmune exposure and bound death at six', () => {
 for (const hazard of ['extreme-cold', 'extreme-heat', 'toxic-fog', 'suffocation'] as const) {
  assert.equal(world.resolveHazardExposure(hazard, { exhaustion: 2, saveTotal: 11, saveDC: 12 }).exhaustion, 3);
  assert.equal(world.resolveHazardExposure(hazard, { exhaustion: 2, saveTotal: 12, saveDC: 12 }).exhaustion, 2);
  assert.equal(world.resolveHazardExposure(hazard, { exhaustion: 2, saveTotal: 1, saveDC: 12, immune: true }).exhaustion, 2);
 }
 assert.deepEqual(world.exhaustionEffects(3, 30), { d20Penalty: 6, speedPenaltyFeet: 15, speedFeet: 15, dead: false });
 assert.equal(world.resolveHazardExposure('suffocation', { exhaustion: 5, saveTotal: 1, saveDC: 10, levels: 2 }).dead, true);
 assert.throws(() => world.exhaustionEffects(7));
});
test('chase free Dash allowance is 3+CON, extra Dash requires DC10 and can exhaust', () => {
 let state: world.ChaseState = { distanceFeet: 30, dashesUsed: 0, exhaustion: 0 };
 const input = { runnerMovementFeet: 10, pursuerMovementFeet: 20, constitutionModifier: 1, dash: true };
 for (let i = 0; i < 4; i++) state = world.chaseStep(state, input);
 assert.equal(state.exhaustion, 0); assert.equal(state.dashesUsed, 4);
 assert.throws(() => world.chaseStep(state, input), /CON save/);
 assert.equal(world.chaseStep(state, { ...input, conSaveTotal: 9 }).exhaustion, 1);
 assert.equal(world.chaseStep(state, { ...input, conSaveTotal: 10 }).exhaustion, 0);
 assert.equal(world.chaseStep(state, { ...input, constitutionModifier: -5, conSaveTotal: 9 }).freeDashes, 0);
 assert.equal(state.exhaustion, 0);
});
test('chase distance clamps at capture/escape and setting d20 complications reduce movement', () => {
 const input = { runnerMovementFeet: 30, pursuerMovementFeet: 0, constitutionModifier: 0, dash: false };
 assert.equal(world.chaseStep({ distanceFeet: 110, dashesUsed: 0, exhaustion: 0 }, input).status, 'escaped');
 assert.equal(world.chaseStep({ distanceFeet: 5, dashesUsed: 0, exhaustion: 0 }, { ...input, pursuerMovementFeet: 60 }).status, 'caught');
 const complication = world.chaseStep({ distanceFeet: 30, dashesUsed: 0, exhaustion: 0 }, { ...input, complicationFace: 1, complications: [{ min: 1, max: 3, id: 'rubble', movementPenaltyFeet: 10 }] });
 assert.equal(complication.distanceFeet, 50); assert.equal(complication.complicationId, 'rubble');
 assert.equal(world.chaseStep({ distanceFeet: 120, dashesUsed: 0, exhaustion: 0 }, input).distanceFeet, 120);
 assert.equal(world.chaseStep({ distanceFeet: 50, dashesUsed: 10, exhaustion: 5 }, { ...input, dash: true, conSaveTotal: 1 }).status, 'dead');
});
test('faction renown clamps 0..10; explicit setting policy unlocks all four benefit kinds', () => {
 const policy: world.RenownUnlock[] = [{ at: 2, benefit: 'safe-shelter' }, { at: 4, benefit: 'merchant-discount', value: 10 }, { at: 6, benefit: 'sidekick' }, { at: 8, benefit: 'unique-quest' }];
 assert.equal(world.changeRenown(9, 4), 10); assert.equal(world.changeRenown(2, -5), 0);
 assert.equal(world.renownBenefits(3, policy).length, 1); assert.equal(world.renownBenefits(10, policy).length, 4);
 assert.equal(world.renownBenefits(4, policy)[1].value, 10);
 assert.throws(() => world.renownBenefits(11, policy));
});
test('completed camp rest grants configured active facilities once per rest ID', () => {
 const upgrades: world.CampUpgrade[] = [{ id: 'forge', facility: 'forge', active: true, bonuses: { equipment: 1 } }, { id: 'table', facility: 'alchemy-table', active: true, bonuses: { supplies: 2 } }, { id: 'terminal', facility: 'info-terminal', active: false, bonuses: { intel: 1 } }];
 const result = world.campLongRestBenefits(upgrades, { restId: 'day-2', lastAppliedRestId: 'day-1' });
 assert.deepEqual(result.bonuses, { equipment: 1, supplies: 2 }); assert.equal(result.applied, true);
 assert.equal(world.campLongRestBenefits(upgrades, { restId: 'day-2', lastAppliedRestId: result.appliedRestId }).applied, false);
 assert.throws(() => world.campLongRestBenefits([upgrades[0], upgrades[0]], { restId: 'day-3', lastAppliedRestId: null }));
 assert.equal(upgrades[2].active, false);
});
