import test from 'node:test';
import assert from 'node:assert/strict';
import {
 CombatTurnEngine, COMBAT_PHASES, createCombatState, makeCombatant, orderCombatInitiative,
 rollCombatInitiative, opportunityProvoked, combatDodgeBenefits,
 type CombatAdapters, type Combatant, type CombatState, type ActionIntent,
} from '../packages/rules-engine/combat.ts';
import { resolveAttack, rollD20 } from '../packages/rules-engine/index.ts';

const sequence = (...values: number[]) => {
 let index = 0; return (min: number, max: number) => { const value = values[index++]; assert.ok(value !== undefined && value >= min && value <= max, `unexpected die ${value} in ${min}..${max}`); return value; };
};
const hero = (id = 'a', patch: Partial<Combatant> = {}) => makeCombatant({ id, side: id === 'b' ? 'enemy' : 'party', dexterity: 14, strength: 16, speed: 30, hp: 20, maxHp: 20, ...patch });
const adapters: CombatAdapters = {
 attack: ({ actor, rng, state, targetId, attackCount, helpAdvantage }) => {
  if (!targetId || !state.actors[targetId]) throw new Error('Attack requires a target');
  const face = rollD20(rng, helpAdvantage); const result = resolveAttack(face, 5, 12);
  return { kind: 'resolved-attack', detail: { ...result, face, hidden: !!actor.hidden, attackCount, helpAdvantage } };
 },
 magic: ({ payload }) => ({ kind: 'resolved-magic', detail: payload }),
 utilize: ({ payload }) => ({ kind: 'resolved-object', detail: payload }),
 prepareSpell: ({ spellId, slotSpent }) => ({ kind: 'spell-prepared', detail: { spellId, slotSpent } }),
 releaseSpell: ({ spellId }) => ({ kind: 'spell-released', detail: { spellId } }),
};
function setup(patch: Partial<Combatant> = {}, rng = sequence(12, 8, 15, 16, 17), custom: CombatAdapters = adapters) {
 const state = createCombatState([hero('a', patch), hero('b')], rng, ['a', 'b']);
 const engine = new CombatTurnEngine(state, rng, custom); engine.startTurn(); return engine;
}
const next = (engine: CombatTurnEngine) => { engine.endTurn(engine.activeActorId); engine.startTurn(); };

test('seven distinct ledger phases and explicit player/GM initiative ties', () => {
 assert.equal(COMBAT_PHASES.length, 7);
 assert.throws(() => orderCombatInitiative([{ actorId: 'a', face: 10, total: 12, surprised: false }, { actorId: 'b', face: 10, total: 12, surprised: false }]), /tie requires/);
 assert.deepEqual(orderCombatInitiative([{ actorId: 'a', face: 10, total: 12, surprised: false }, { actorId: 'b', face: 10, total: 12, surprised: false }], ['b', 'a']).map(e => e.actorId), ['b', 'a']);
});
test('surprise is initiative disadvantage, invisible cancels it, Alert adds PB', () => {
 const rolled = rollCombatInitiative([hero('a', { surprised: true }), hero('b', { surprised: true, conditions: ['Invisible'], alertLevel: 5 })], sequence(18, 3, 10));
 assert.deepEqual(rolled.map(e => [e.face, e.total]), [[3, 5], [10, 15]]);
 const engine = setup({ surprised: true }, sequence(15, 14, 8));
 engine.takeAction('a', { action: 'Dash' }); assert.equal(engine.movementRemaining(), 60);
});
test('movement splits before, between and after attacks; Extra Attack is finite', () => {
 const e = setup({ attacksPerAction: 2 });
 e.move('a', { feet: 10 }); e.takeAction('a', { action: 'Attack' }); e.attack('a', 'b', {});
 e.move('a', { feet: 5 }); e.attack('a', 'b', {}); e.move('a', { feet: 15 });
 assert.equal(e.movementRemaining(), 0); assert.throws(() => e.attack('a', 'b', {}), /No attacks/);
 assert.deepEqual(e.snapshot().events.filter(x => x.kind === 'movement').map(x => (x.detail as { attacksMade: number }).attacksMade), [0, 1, 2]);
});
test('wrong actor, second action and action before start/end are rejected atomically', () => {
 const e = setup(); assert.throws(() => e.takeAction('b', { action: 'Dash' }), /Not this/);
 e.takeAction('a', { action: 'Dodge' }); const snapshot = e.snapshot();
 assert.throws(() => e.takeAction('a', { action: 'Dash' }), /already spent/); assert.deepEqual(e.snapshot(), snapshot);
 e.endTurn('a'); assert.throws(() => e.move('a', { feet: 1 }), /not open/);
});
test('start/end hooks execute once at the correct boundary and snapshots are isolated', () => {
 const e = setup({}, sequence(12, 8), { ...adapters, startTurn: ({ actor }) => { actor.hp--; return [{ kind: 'periodic-damage', detail: 1 }]; }, endTurn: ({ actor }) => { actor.hp++; return [{ kind: 'end-save', detail: true }]; } });
 assert.equal(e.snapshot().actors.a.hp, 19); assert.throws(() => e.startTurn(), /not ended/);
 const copy = e.snapshot(); copy.actors.a.hp = 0; assert.equal(e.snapshot().actors.a.hp, 19);
 e.endTurn('a'); assert.equal(e.snapshot().actors.a.hp, 20);
 assert.deepEqual(e.snapshot().events.map(x => [x.kind, x.phase]), [['turn-start', 'start'], ['periodic-damage', 'start'], ['end-save', 'end'], ['turn-end', 'end']]);
});
test('Dash, terrain, crawling, climb and stand spend actual movement cumulatively', () => {
 const e = setup({ conditions: ['Prone'] });
 e.move('a', { feet: 5, difficultTerrain: true }); assert.equal(e.movementRemaining(), 15);
 e.standUp('a'); assert.equal(e.movementRemaining(), 0); e.takeAction('a', { action: 'Dash' });
 assert.equal(e.move('a', { feet: 5, climbing: true, difficultTerrain: true }), 15); assert.equal(e.movementRemaining(), 15);
 assert.throws(() => e.move('a', { feet: 16 }), /Insufficient/);
});
test('speed zero, exhaustion and fear constrain movement; standing cannot use zero speed', () => {
 const e = setup({ conditions: ['Prone', 'Grappled'] }); assert.throws(() => e.standUp('a'), /Insufficient/); assert.throws(() => e.move('a', { feet: 1 }), /Insufficient/);
 const tired = setup({ exhaustion: 2 }, sequence(18, 8)); assert.equal(tired.movementRemaining(), 20);
 const afraid = setup({ conditions: ['Frightened'] }); assert.throws(() => afraid.move('a', { feet: 5, approachesFearSource: true }), /fear/);
});
test('long and high jumps use Strength and consume movement with standing half distance', () => {
 const e = setup(); e.jump('a', 'long', 8, 0); assert.equal(e.movementRemaining(), 22);
 assert.throws(() => e.jump('a', 'high', 4, 0), /Strength/); e.jump('a', 'high', 6, 10); assert.equal(e.movementRemaining(), 6);
});
test('Bonus Action requires a granted feature and correct core action binding', () => {
 const e = setup({ bonusActions: ['Cunning Action'], bonusActionGrants: { 'Cunning Action': ['Dash', 'Hide', 'Disengage'] } });
 assert.throws(() => e.bonusAction('a', 'Rage'), /No feature/);
 assert.throws(() => e.bonusAction('a', 'Cunning Action', { action: { action: 'Dodge' } }), /does not grant/);
 e.bonusAction('a', 'Cunning Action', { action: { action: 'Dash' } });
 e.takeAction('a', { action: 'Dodge' }); assert.equal(e.movementRemaining(), 60); assert.throws(() => e.bonusAction('a', 'Cunning Action'), /already spent/);
});
test('one free object interaction; Utilize remains available for a second object', () => {
 const e = setup(); e.interactObject('a', 'door'); assert.throws(() => e.interactObject('a', 'lever'), /already spent/);
 e.takeAction('a', { action: 'Utilize', payload: { objectId: 'lever' } }); assert.equal(e.snapshot().ledger.action, 'Utilize');
});
test('weapon equip/unequip is per attack and does not spend free object', () => {
 const e = setup({ attacksPerAction: 2 }); e.takeAction('a', { action: 'Attack' }); e.weaponInteraction('a', 'equip', 'sword');
 assert.throws(() => e.weaponInteraction('a', 'unequip', 'sword'), /One equip/); e.attack('a', 'b', {});
 assert.throws(() => e.weaponInteraction('a', 'unequip', 'sword', 'after'), /One equip/);
 e.attack('a', 'b', {}); e.weaponInteraction('a', 'unequip', 'sword', 'after'); e.interactObject('a', 'door');
});
test('Dodge expires at own start, requires sight for attacks and loses benefits at speed zero', () => {
 const e = setup(); e.takeAction('a', { action: 'Dodge' }); assert.deepEqual(combatDodgeBenefits(e.snapshot().actors.a, false), { attackDisadvantage: false, dexteritySaveAdvantage: true });
 next(e); assert.equal(e.snapshot().actors.a.dodge, true); next(e); assert.equal(e.snapshot().actors.a.dodge, false);
 assert.equal(combatDodgeBenefits(hero('a', { dodge: true, conditions: ['Grappled'] }), true).dexteritySaveAdvantage, false);
});
test('Hide checks DC15 and records discovery DC; an attack sees Invisible then ends Hide', () => {
 const e = setup({ stealthBonus: 4 }, sequence(12, 8, 11, 14));
 e.takeAction('a', { action: 'Hide', heavilyObscured: true, cover: 'none', outsideEnemySight: true });
 assert.deepEqual(e.snapshot().actors.a.hidden, { dc: 15, grantsInvisible: true }); next(e); next(e);
 e.takeAction('a', { action: 'Attack' }); const hit = e.attack('a', 'b', {}); assert.equal((hit.detail as { hidden: boolean }).hidden, true);
 assert.equal(e.snapshot().actors.a.hidden, null); assert.ok(!e.snapshot().actors.a.conditions.includes('Invisible'));
});
test('Hide concealment and sight are mandatory; Nat20 is not check auto-success', () => {
 const e = setup({ stealthBonus: -10 }, sequence(12, 8, 20));
 assert.throws(() => e.takeAction('a', { action: 'Hide', heavilyObscured: false, cover: 'half', outsideEnemySight: true }), /concealment/);
 assert.equal(e.snapshot().ledger.action, null);
 e.takeAction('a', { action: 'Hide', heavilyObscured: false, cover: 'total', outsideEnemySight: true }); assert.equal(e.snapshot().actors.a.hidden, undefined);
});
test('ending Hide preserves Invisible granted by another source', () => {
 const e = setup({ conditions: ['Invisible'], stealthBonus: 5 }, sequence(12, 8, 5, 10));
 e.takeAction('a', { action: 'Hide', heavilyObscured: true, cover: 'none', outsideEnemySight: true }); e.endHidden('a', 'loud-sound');
 assert.ok(e.snapshot().actors.a.conditions.includes('Invisible'));
});
test('Search and Study enforce Wisdom/Intelligence skill families and exact checks', () => {
 const e = setup({ checkBonuses: { perception: 5, history: 3 } }, sequence(12, 8, 10, 12));
 assert.throws(() => e.takeAction('a', { action: 'Search', skill: 'history', dc: 15 }), /does not match/);
 const search = e.takeAction('a', { action: 'Search', skill: 'perception', dc: 15 }); assert.equal((search!.detail as { success: boolean }).success, true);
 next(e); next(e); const study = e.takeAction('a', { action: 'Study', skill: 'history', dc: 15 }); assert.equal((study!.detail as { success: boolean }).success, true);
});
test('Influence willing/unwilling has no dice; hesitant uses max15/Intelligence and attitude', () => {
 const e = setup({ checkBonuses: { persuasion: 4 } }, sequence(12, 8, 5, 16));
 const intent = { action: 'Influence', skill: 'persuasion', targetIntelligence: 18, attitude: 'friendly', willingness: 'willing' } as const;
 assert.equal((e.takeAction('a', intent)!.detail as { success: boolean }).success, true); next(e); next(e);
 assert.equal((e.takeAction('a', { ...intent, willingness: 'hesitant' })!.detail as { total: number }).total, 20);
});
test('Help proficiency and distance are checked; benefit expires at helper start', () => {
 const state = createCombatState([hero(), hero('b'), hero('c')], sequence(18, 12, 5));
 const e = new CombatTurnEngine(state, sequence(15), adapters); e.startTurn();
 assert.throws(() => e.takeAction('a', { action: 'Help', allyId: 'c', kind: 'check', proficient: false, skill: 'perception', assistancePossible: true }), /proficiency/);
 e.takeAction('a', { action: 'Help', allyId: 'c', kind: 'attack', targetId: 'b', targetDistance: 5, assistancePossible: true });
 assert.equal(e.snapshot().help.length, 1); next(e); next(e); next(e); assert.equal(e.snapshot().help.length, 0);
});
test('Magic slot expenditure is once per actor per turn; slotless casts do not count', () => {
 const e = setup({ bonusActions: ['Healing Word'] }); e.takeAction('a', { action: 'Magic', payload: 'spell', slotSpent: true });
 assert.throws(() => e.bonusAction('a', 'Healing Word', { slotSpent: true, payload: 'healing' }), /one spell slot/);
 e.bonusAction('a', 'Healing Word', { payload: 'slotless' }); assert.deepEqual(e.snapshot().slotSpentBy, ['a']);
 next(e); assert.deepEqual(e.snapshot().slotSpentBy, []);
});
test('missing or throwing server resolvers reject atomically without resource loss', () => {
 const e = setup({}, sequence(12, 8), {}); assert.throws(() => e.takeAction('a', { action: 'Magic', payload: {}, slotSpent: true }), /resolver is required/);
 assert.deepEqual(e.snapshot().slotSpentBy, []); assert.equal(e.snapshot().ledger.action, null);
 const bad = setup({}, sequence(12, 8), { utilize: ({ actor }) => { actor.hp = 0; throw new Error('Object failure'); } });
 assert.throws(() => bad.interactObject('a', 'door'), /Object failure/); assert.equal(bad.snapshot().actors.a.hp, 20);
});
test('reactions interrupt own turn too, suspend actions, consume once and reset at own start', () => {
 const e = setup({ reactionFeatures: ['Shield'] }); const id = e.openReactionWindow('hit', ['a'], 'before');
 assert.throws(() => e.takeAction('a', { action: 'Dash' }), /reaction window/);
 e.react('a', id, { kind: 'feature', feature: 'Shield', payload: {}, slotSpent: true }); e.closeReactionWindow(id);
 assert.equal(e.snapshot().actors.a.reactionAvailable, false); next(e); assert.equal(e.snapshot().actors.a.reactionAvailable, false); next(e); assert.equal(e.snapshot().actors.a.reactionAvailable, true);
});
test('reaction windows require explicit decline, preserve phase, reject stale/replayed responses', () => {
 const e = setup(); const id = e.openReactionWindow('trigger', ['a', 'b']); assert.throws(() => e.closeReactionWindow(id), /must respond/);
 e.react('a', id, { kind: 'pass' }); assert.throws(() => e.react('a', id, { kind: 'pass' }), /already responded/);
 e.react('b', id, { kind: 'pass' }); e.closeReactionWindow(id); assert.equal(e.snapshot().phase, 'start'); assert.throws(() => e.react('a', id, { kind: 'pass' }), /not current/);
});
test('Opportunity Attack occurs before leaving reach and is one attack, never Extra Attack', () => {
 const e = setup(); const context = { moverId: 'a', attackerId: 'b', distanceBefore: 5, distanceAfter: 10, reach: 5, canSeeMover: true, movement: 'speed' } as const;
 const id = e.openOpportunityWindow(context)!; assert.ok(id);
 const result = e.react('b', id, { kind: 'opportunity', payload: {} }); assert.equal((result!.detail as { attackCount: number }).attackCount, 1);
 e.closeReactionWindow(id); assert.equal(e.openOpportunityWindow(context), null);
});
test('teleport, forced displacement, unseen mover, Disengage and staying in reach do not provoke', () => {
 const e = setup(); const base = { moverId: 'a', attackerId: 'b', distanceBefore: 5, distanceAfter: 10, reach: 5, canSeeMover: true, movement: 'speed' } as const;
 for (const context of [{ ...base, movement: 'forced' as const }, { ...base, movement: 'teleport' as const }, { ...base, canSeeMover: false }, { ...base, distanceAfter: 5 }]) assert.equal(opportunityProvoked(e.snapshot(), context), false);
 e.takeAction('a', { action: 'Disengage' }); assert.equal(opportunityProvoked(e.snapshot(), base), false);
});
test('Ready Attack spends action now and Reaction after matching trigger, only one attack', () => {
 const e = setup({ attacksPerAction: 3 }); e.takeAction('a', { action: 'Ready', trigger: 'door-opens', response: { kind: 'action', intent: { action: 'Attack' }, targetId: 'b' } });
 assert.equal(e.snapshot().actors.a.reactionAvailable, true); next(e);
 const id = e.openReactionWindow('door-opens', ['a']); const result = e.react('a', id, { kind: 'ready' }); assert.equal((result!.detail as { attackCount: number }).attackCount, 1);
 e.closeReactionWindow(id); assert.equal(e.snapshot().actors.a.readied, null);
});
test('Ready spell pays slot and concentration at preparation even if never released', () => {
 const e = setup(); e.takeAction('a', { action: 'Ready', trigger: 'enemy', response: { kind: 'spell', spellId: 'fireball', slotSpent: true } });
 assert.deepEqual(e.snapshot().slotSpentBy, ['a']); assert.equal(e.snapshot().actors.a.concentrating, 'ready:fireball'); next(e); next(e);
 assert.equal(e.snapshot().actors.a.readied, null); assert.equal(e.snapshot().actors.a.concentrating, null);
 assert.equal(e.snapshot().events.filter(x => x.kind === 'spell-prepared').length, 1); assert.equal(e.snapshot().events.filter(x => x.kind === 'spell-released').length, 0);
});
test('Ready concentration loss prevents release; ignoring trigger preserves readiness', () => {
 const e = setup(); e.takeAction('a', { action: 'Ready', trigger: 'enemy', response: { kind: 'spell', spellId: 'bolt', slotSpent: false } }); next(e);
 const ignored = e.openReactionWindow('enemy', ['a']); e.react('a', ignored, { kind: 'pass' }); e.closeReactionWindow(ignored); assert.ok(e.snapshot().actors.a.readied);
 e.breakConcentration('a'); const id = e.openReactionWindow('enemy', ['a']); assert.throws(() => e.react('a', id, { kind: 'ready' }), /trigger does not match/); assert.equal(e.snapshot().actors.a.reactionAvailable, true);
});
test('Ready movement is bounded by Speed and requires actual chosen distance', () => {
 const e = setup(); e.takeAction('a', { action: 'Ready', trigger: 'enemy', response: { kind: 'move' } }); next(e); const id = e.openReactionWindow('enemy', ['a']);
 assert.throws(() => e.react('a', id, { kind: 'ready', feet: 31 }), /movement/); const result = e.react('a', id, { kind: 'ready', feet: 20 }); assert.equal((result!.detail as { feet: number }).feet, 20);
});
test('incapacitation blocks actions/bonus/reactions; surprise never does', () => {
 const e = setup({ conditions: ['Stunned'], bonusActions: ['Rage'] }, sequence(18, 17, 8)); assert.throws(() => e.takeAction('a', { action: 'Dash' }), /cannot act/); assert.throws(() => e.bonusAction('a', 'Rage'), /cannot act/);
 const id = e.openReactionWindow('hit', ['a']); assert.throws(() => e.react('a', id, { kind: 'feature', feature: 'Shield', payload: {} }), /unavailable/);
});
test('start turn death saves: natural20 revives prone, natural1 adds two failures; stable skips roll', () => {
 const e = setup({ hp: 0, conditions: ['Unconscious'] }, sequence(18, 17, 8, 20)); assert.equal(e.snapshot().actors.a.hp, 1); assert.deepEqual(e.snapshot().actors.a.conditions, ['Prone']);
 const fail = setup({ hp: 0, conditions: ['Unconscious'], death: { success: 0, failure: 1 } }, sequence(18, 17, 8, 1)); assert.equal(fail.snapshot().actors.a.dead, true);
 const stable = setup({ hp: 0, conditions: ['Unconscious'], stable: true }, sequence(18, 17, 8)); assert.ok(stable.snapshot().actors.a.stable);
});
test('end turn reaction hooks block advancement until all responses; rounds advance at wrap', () => {
 const e = setup(); e.endTurn('a'); const id = e.openReactionWindow('legendary-action', ['b']); assert.throws(() => e.startTurn(), /Unresolved/);
 e.react('b', id, { kind: 'pass' }); e.closeReactionWindow(id); e.startTurn(); assert.equal(e.activeActorId, 'b'); assert.equal(e.snapshot().round, 1); next(e); assert.equal(e.snapshot().round, 2);
});

test('Help attack advantage is supplied to the server resolver and consumed even on a miss', () => {
 const state = createCombatState([hero('a', { attacksPerAction: 2 }), hero('b'), hero('c')], sequence(18, 12, 5));
 state.help = [{ helperId: 'c', allyId: 'a', targetId: 'b' }];
 const e = new CombatTurnEngine(state, sequence(1, 2, 10), adapters); e.startTurn();
 e.takeAction('a', { action: 'Attack' }); const first = e.attack('a', 'b', {}); const second = e.attack('a', 'b', {});
 assert.equal((first.detail as { helpAdvantage: boolean }).helpAdvantage, true);
 assert.equal((first.detail as { hit: boolean }).hit, false);
 assert.equal((second.detail as { helpAdvantage: boolean }).helpAdvantage, false); assert.equal(e.snapshot().help.length, 0);
});
test('all twelve core actions are explicitly admitted with valid server-owned intents', () => {
 const intents: ActionIntent[] = [
 { action: 'Attack' }, { action: 'Magic', slotSpent: false, payload: {} }, { action: 'Utilize', payload: {} },
 { action: 'Dash' }, { action: 'Disengage' }, { action: 'Dodge' },
 { action: 'Hide', heavilyObscured: true, outsideEnemySight: true, cover: 'none' },
 { action: 'Search', skill: 'perception', dc: 15 }, { action: 'Study', skill: 'history', dc: 15 },
 { action: 'Influence', skill: 'persuasion', targetIntelligence: 10, attitude: 'indifferent', willingness: 'willing' },
 { action: 'Help', allyId: 'c', kind: 'check', proficient: true, skill: 'history', assistancePossible: true },
 { action: 'Ready', trigger: 'gate opens', response: { kind: 'action', intent: { action: 'Dodge' } } },
 ];
 for (const intent of intents) {
  const state = createCombatState([hero('a', { stealthBonus: 5, checkBonuses: { perception: 5, history: 5 } }), hero('b'), hero('c')], sequence(18, 12, 5));
  const e = new CombatTurnEngine(state, sequence(15), adapters); e.startTurn(); e.takeAction('a', intent); assert.equal(e.snapshot().ledger.action, intent.action);
 }
});
test('Readied nonattack core actions apply to the reactor without spending active actor action', () => {
 const e = setup(); e.takeAction('a', { action: 'Ready', trigger: 'gate', response: { kind: 'action', intent: { action: 'Dodge' } } }); next(e);
 const id = e.openReactionWindow('gate', ['a']); e.react('a', id, { kind: 'ready' }); e.closeReactionWindow(id);
 assert.equal(e.snapshot().actors.a.dodge, true); assert.equal(e.snapshot().ledger.action, null);
});

test('releasing a concentration spell preserves concentration established by spell resolver', () => {
 const e = setup({}, sequence(12, 8), { ...adapters, releaseSpell: ({ actor, spellId }) => { actor.concentrating = spellId; return { kind: 'spell-released', detail: spellId }; } });
 e.takeAction('a', { action: 'Ready', trigger: 'enemy', response: { kind: 'spell', spellId: 'hold-person', slotSpent: true } }); next(e);
 const id = e.openReactionWindow('enemy', ['a']); e.react('a', id, { kind: 'ready' }); e.closeReactionWindow(id);
 assert.equal(e.snapshot().actors.a.concentrating, 'hold-person');
});

test('own-turn slotted reactions and actions share one budget in either order, atomically', () => {
 for (const reactionFirst of [false, true]) {
  const e = setup({ reactionFeatures: ['Shield'] });
  if (!reactionFirst) e.takeAction('a', { action: 'Magic', payload: 'fireball', slotSpent: true });
  const id = e.openReactionWindow('hit', ['a']);
  if (reactionFirst) {
   e.react('a', id, { kind: 'feature', feature: 'Shield', payload: {}, slotSpent: true }); e.closeReactionWindow(id);
   const before = e.snapshot();
   assert.throws(() => e.takeAction('a', { action: 'Magic', payload: 'fireball', slotSpent: true }), /one spell slot/);
   assert.deepEqual(e.snapshot(), before);
   e.takeAction('a', { action: 'Magic', payload: 'wand', slotSpent: false });
  } else {
   const before = e.snapshot();
   assert.throws(() => e.react('a', id, { kind: 'feature', feature: 'Shield', payload: {}, slotSpent: true }), /one spell slot/);
   assert.deepEqual(e.snapshot(), before);
   e.react('a', id, { kind: 'feature', feature: 'Shield', payload: 'free-feature', slotSpent: false }); e.closeReactionWindow(id);
  }
  assert.deepEqual(e.snapshot().slotSpentBy, ['a']); assert.equal(e.snapshot().actors.a.reactionAvailable, false);
 }
});
test('a new global turn permits a slot reaction without resetting Reaction at every turn', () => {
 const e = setup({ reactionFeatures: ['Shield'] });
 e.takeAction('a', { action: 'Magic', payload: 'fireball', slotSpent: true }); next(e);
 const id = e.openReactionWindow('enemy-hit', ['a']);
 e.react('a', id, { kind: 'feature', feature: 'Shield', payload: {}, slotSpent: true }); e.closeReactionWindow(id);
 assert.deepEqual(e.snapshot().slotSpentBy, ['a']); assert.equal(e.snapshot().actors.a.reactionAvailable, false);
 next(e); assert.deepEqual(e.snapshot().slotSpentBy, []); assert.equal(e.snapshot().actors.a.reactionAvailable, true);
});
test('Action Surge rejects all Magic and Ready Magic forms without consuming any resource', () => {
 const e = setup({ actionSurgeUses: 2 });
 const forbidden: ActionIntent[] = [
  { action: 'Magic', slotSpent: true, payload: 'fireball' },
  { action: 'Magic', slotSpent: false, payload: 'cantrip-wand-scroll-feat' },
  { action: 'Ready', trigger: 'gate', response: { kind: 'spell', spellId: 'fireball', slotSpent: true } },
  { action: 'Ready', trigger: 'gate', response: { kind: 'spell', spellId: 'cantrip', slotSpent: false } },
  { action: 'Ready', trigger: 'gate', response: { kind: 'action', intent: { action: 'Magic', slotSpent: false, payload: 'wand' } } },
 ];
 for (const intent of forbidden) { const before = e.snapshot(); assert.throws(() => e.actionSurge('a', intent), /cannot take Magic/); assert.deepEqual(e.snapshot(), before); }
 e.actionSurge('a', { action: 'Dash' });
 e.takeAction('a', { action: 'Magic', payload: 'fireball', slotSpent: true });
 assert.equal(e.snapshot().ledger.action, 'Magic'); assert.equal(e.snapshot().ledger.actionSurge, 'Dash');
 assert.equal(e.snapshot().actors.a.actionSurgeUses, 1);
 assert.throws(() => e.actionSurge('a', { action: 'Dodge' }), /already used/);
 next(e); assert.throws(() => e.actionSurge('a', { action: 'Dodge' }), /Not this/);
 next(e); e.actionSurge('a', { action: 'Dodge' }); assert.equal(e.snapshot().actors.a.actionSurgeUses, 0);
 next(e); next(e); assert.throws(() => e.actionSurge('a', { action: 'Dash' }), /No Action Surge/);
});
test('Action Surge Attack keeps normal Attack leftovers and supports weapon interactions', () => {
 const e = setup({ actionSurgeUses: 1, attacksPerAction: 2 }, sequence(12, 8, 14, 14, 14, 14));
 e.takeAction('a', { action: 'Attack' }); e.attack('a', 'b', {});
 e.actionSurge('a', { action: 'Attack' }); assert.equal(e.snapshot().ledger.attacksRemaining, 3);
 e.weaponInteraction('a', 'equip', 'sword');
 for (let i = 0; i < 3; i++) e.attack('a', 'b', {});
 assert.throws(() => e.attack('a', 'b', {}), /No attacks/);
 const beforeNormal = setup({ actionSurgeUses: 1 }); beforeNormal.actionSurge('a', { action: 'Attack' });
 beforeNormal.weaponInteraction('a', 'equip', 'sword'); beforeNormal.attack('a', 'b', {});
 beforeNormal.takeAction('a', { action: 'Magic', payload: 'cantrip', slotSpent: false });
 assert.equal(beforeNormal.snapshot().ledger.action, 'Magic');
});
test('Action Surge can Ready a mundane response; failures do not consume a use', () => {
 const e = setup({ actionSurgeUses: 1 });
 assert.throws(() => e.actionSurge('a', { action: 'Hide', heavilyObscured: false, cover: 'none', outsideEnemySight: false }), /concealment/);
 assert.equal(e.snapshot().actors.a.actionSurgeUses, 1);
 e.actionSurge('a', { action: 'Ready', trigger: 'gate', response: { kind: 'action', intent: { action: 'Dodge' } } });
 const id = e.openReactionWindow('gate', ['a']); e.react('a', id, { kind: 'ready' }); e.closeReactionWindow(id);
 assert.equal(e.snapshot().actors.a.dodge, true); assert.equal(e.snapshot().actors.a.reactionAvailable, false);
 assert.throws(() => setup().actionSurge('a', { action: 'Dash' }), /No Action Surge/);
 assert.throws(() => hero('a', { actionSurgeUses: 3 }), /Invalid Action Surge/);
});

test('v14 squeeze, climb and rough terrain add and failed jump spends nothing',()=>{
 const e=setup();
 assert.equal(e.move('a',{feet:5,climbing:true,squeezing:true,difficultTerrain:true}),20);
 assert.equal(e.movementRemaining(),10);
 assert.throws(()=>e.jump('a','long',10,10));
 assert.equal(e.movementRemaining(),10);
 const fresh=setup();
 fresh.jump('a','long',12,10);
 assert.equal(fresh.movementRemaining(),8);
 assert.throws(()=>fresh.jump('a','long',9,0),/Strength/);
});
