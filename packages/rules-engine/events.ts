/** RL-07 event timing and monster traits. Domain authority: Pilot v8 docs00/15/16.
 * Monster timing/recharge: https://www.dndbeyond.com/sources/dnd/br-2024/how-to-use-a-monster
 * Trait data: SRD 5.2.1, Troll and Zombie entries.
 * Lair count 20 losing ties is expressly required by v8 even for 2025 statblocks.
 * Inputs are trusted server combat windows, never LLM-created mutations. Returned
 * action effects go through the shared combat/spell pipeline; no damage is averaged.
 * All state is serializable and transitions are immutable. Persist with the turn.
 */
import { randomInt } from 'node:crypto';
import { ABILITIES, CONDITIONS, effectiveConditions, rollD20, rollDie, type Ability, type Condition, type RNG } from './index.ts';

export const CREATURE_TYPES = ['Aberration','Beast','Celestial','Construct','Dragon','Elemental','Fey','Fiend','Giant','Humanoid','Monstrosity','Ooze','Plant','Undead'] as const;
export const MONSTER_SIZES = ['Tiny','Small','Medium','Large','Huge','Gargantuan'] as const;
export const MOVEMENT_MODES = ['Walk','Climb','Fly','Swim','Burrow'] as const;
export const EVENT_DAMAGE_TYPES = ['acid','bludgeoning','cold','fire','force','lightning','necrotic','piercing','poison','psychic','radiant','slashing','thunder'] as const;
export type EventDamageType = typeof EVENT_DAMAGE_TYPES[number];
export type CreatureType = typeof CREATURE_TYPES[number];
export type MonsterSize = typeof MONSTER_SIZES[number];
export type MonsterAction<Effect = unknown> = {
 id: string; name: string; effect: Effect;
 recharge?: { minimum: number; maximum: number };
};
export type MonsterTraits = {
 bloodiedFrenzy?: true;
 packTactics?: true;
 magicResistance?: { against: 'spells' | 'spells-and-magical-effects' };
 undeadFortitude?: true;
 regeneration?: {
  hitPoints: number; suppressedBy: EventDamageType[]; minimumHitPoints: number;
  diesAtZeroWithoutRegeneration: boolean;
 };
};
/** No creature, ability, resource count or effect is inferred from CR/name. */
export interface IMonsterStatblock<Effect = unknown> {
 id: string; name: string; source: string; creatureType: CreatureType; size: MonsterSize;
 armorClass: number; maxHitPoints: number;
 abilities: Record<Ability, number>; savingThrows: Record<Ability, number>;
 initiativeBonus: number; speeds: Partial<Record<typeof MOVEMENT_MODES[number], number>>;
 damageImmunities: EventDamageType[]; damageResistances: EventDamageType[];
 damageVulnerabilities: EventDamageType[]; conditionImmunities: Condition[];
 actions: MonsterAction<Effect>[]; traits: MonsterTraits;
 multiattack?: { id: string; attacks: { actionId: string; count: number }[] }[];
 legendary?: { uses: number; actions: { actionId: string; cost: number; maxUsesPerCycle?: number }[] };
 legendaryResistance?: { uses: number; lairUses?: number };
 lair?: { actions: { actionId: string; cannotRepeatConsecutively: boolean }[] };
}
export type MonsterEventState = {
 monsterId: string; hp: number; dead: boolean; conditions: Condition[];
 inLair: boolean; legendaryRemaining: number; resistanceRemaining: number;
 rechargeReady: Record<string, boolean>; legendaryActionUses: Record<string, number>;
 regenerationSuppressed: boolean; lastStartTurn: number; lastLegendaryWindow: number;
 lastLairRound: number; lastLairActionId: string | null;
};
export type StartTurnWindow = { actorId: string; turnOrdinal: number };
export type EndTurnWindow = { actorId: string; turnOrdinal: number; phase: 'end-turn' };
export type LairWindow = { round: number; initiativeCount: number; creatureTiesComplete: boolean };
export type InitiativeEntry = { kind: 'creature' | 'lair'; id: string; initiative: number; tieOrder: number };
export type InitiativeParticipant = {
 id: string; initiativeBonus: number; tieOrder: number; surprised: boolean;
 invisible: boolean; advantage: boolean; disadvantage: boolean;
};
export type Point3 = { x: number; y: number; z: number };
export type MovementTrap<Effect = unknown> = {
 id: string; armed: boolean; minimum: Point3; maximum: Point3;
 detectionDC: number; save: { ability: 'dex' | 'con'; dc: number };
 effect: Effect; singleUse: boolean; tieOrder: number;
};
export type WildMagicTable<Effect> = {
 id: string; source: string; entries: { minimum: number; maximum: number; effect: Effect }[];
};
export type ThreatClock<Effect> = {
 id: string; filled: number; segments: number;
 milestones: { segment: number; effect: Effect }[]; firedSegments: number[];
};

function integer(value: number, min: number, max: number, label: string): number {
 if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(`${label} must be an integer in ${min}..${max}`);
 return value;
}
function finite(value: number, label: string): number {
 if (!Number.isFinite(value)) throw new RangeError(`${label} must be finite`);
 return value;
}
function nonempty(value: string, label: string): void {
 if (typeof value !== 'string' || !value.trim()) throw new RangeError(`${label} is required`);
}
const MAX = Number.MAX_SAFE_INTEGER;
const secureRng: RNG = (min, max) => randomInt(min, max + 1);
function unique(values: readonly string[], label: string): void {
 if (new Set(values).size !== values.length) throw new RangeError(`Duplicate ${label}`);
}
function damageTypes(values: EventDamageType[]): void {
 if (!Array.isArray(values) || values.some(v => !EVENT_DAMAGE_TYPES.includes(v))) throw new RangeError('Unknown damage type');
 unique(values, 'damage type');
}
export function validateMonsterStatblock<Effect>(block: IMonsterStatblock<Effect>): void {
 nonempty(block.id, 'Monster id'); nonempty(block.name, 'Monster name'); nonempty(block.source, 'Statblock source');
 if (!CREATURE_TYPES.includes(block.creatureType) || !MONSTER_SIZES.includes(block.size)) throw new RangeError('Unknown creature type or size');
 integer(block.armorClass, 0, MAX, 'AC'); integer(block.maxHitPoints, 1, MAX, 'Maximum HP');
 integer(block.initiativeBonus, -MAX, MAX, 'Initiative bonus');
 for (const ability of ABILITIES) {
  integer(block.abilities[ability], 1, 30, ability); integer(block.savingThrows[ability], -MAX, MAX, `${ability} save`);
 }
 if (!Object.keys(block.speeds).length) throw new RangeError('At least one explicit movement speed is required');
 for (const [mode, speed] of Object.entries(block.speeds)) {
  if (!MOVEMENT_MODES.includes(mode as typeof MOVEMENT_MODES[number])) throw new RangeError('Unknown movement mode');
  integer(speed, 0, MAX, 'Speed');
 }
 damageTypes(block.damageImmunities); damageTypes(block.damageResistances); damageTypes(block.damageVulnerabilities);
 if (block.conditionImmunities.some(c => !CONDITIONS.includes(c))) throw new RangeError('Unknown condition immunity');
 unique(block.actions.map(a => a.id), 'action id');
 for (const action of block.actions) {
  nonempty(action.id, 'Action id'); nonempty(action.name, 'Action name');
  if (action.effect === undefined || action.effect === null) throw new RangeError('Action effect data is required');
  if (action.recharge) {
   integer(action.recharge.minimum, 1, 6, 'Recharge minimum'); integer(action.recharge.maximum, action.recharge.minimum, 6, 'Recharge maximum');
  }
 }
 const requireAction = (id: string) => {
  if (!block.actions.some(a => a.id === id)) throw new RangeError(`Unknown action reference: ${id}`);
 };
 if (block.multiattack) {
  unique(block.multiattack.map(a => a.id), 'Multiattack id');
  for (const option of block.multiattack) {
   nonempty(option.id, 'Multiattack id'); if (!option.attacks.length) throw new RangeError('Multiattack needs attacks');
   for (const attack of option.attacks) { requireAction(attack.actionId); integer(attack.count, 1, MAX, 'Multiattack count'); }
  }
 }
 if (block.legendary) {
  integer(block.legendary.uses, 1, MAX, 'Legendary uses');
  if (!block.legendary.actions.length) throw new RangeError('Legendary options are required');
  unique(block.legendary.actions.map(a => a.actionId), 'legendary option');
  for (const option of block.legendary.actions) {
   requireAction(option.actionId); integer(option.cost, 1, block.legendary.uses, 'Legendary cost');
   if (option.maxUsesPerCycle !== undefined) integer(option.maxUsesPerCycle, 1, MAX, 'Legendary option limit');
  }
 }
 if (block.legendaryResistance) {
  integer(block.legendaryResistance.uses, 1, MAX, 'Resistance uses');
  if (block.legendaryResistance.lairUses !== undefined) integer(block.legendaryResistance.lairUses, 1, MAX, 'Lair resistance uses');
 }
 if (block.lair) {
  if (!block.lair.actions.length) throw new RangeError('Lair options are required');
  unique(block.lair.actions.map(a => a.actionId), 'lair option');
  for (const option of block.lair.actions) requireAction(option.actionId);
 }
 if (block.traits.magicResistance && !['spells','spells-and-magical-effects'].includes(block.traits.magicResistance.against)) throw new RangeError('Invalid Magic Resistance scope');
 if (block.traits.regeneration) {
  integer(block.traits.regeneration.hitPoints, 1, MAX, 'Regeneration HP');
  integer(block.traits.regeneration.minimumHitPoints, 0, block.maxHitPoints, 'Regeneration minimum HP');
  damageTypes(block.traits.regeneration.suppressedBy);
 }
}
function checkState<E>(block: IMonsterStatblock<E>, state: MonsterEventState): void {
 validateMonsterStatblock(block);
 if (state.monsterId !== block.id) throw new RangeError('Statblock/state identity mismatch');
 integer(state.hp, 0, block.maxHitPoints, 'HP'); effectiveConditions(state.conditions);
 integer(state.legendaryRemaining, 0, block.legendary?.uses ?? 0, 'Legendary remaining');
 integer(state.resistanceRemaining, 0, Math.max(block.legendaryResistance?.uses ?? 0, block.legendaryResistance?.lairUses ?? 0), 'Resistance remaining');
 for (const action of block.actions.filter(a => a.recharge)) if (typeof state.rechargeReady[action.id] !== 'boolean') throw new RangeError('Missing recharge state');
}
function canAct(state: MonsterEventState): boolean {
 return !state.dead && state.hp > 0 && !effectiveConditions(state.conditions).includes('Incapacitated');
}
function actionOf<E>(block: IMonsterStatblock<E>, id: string): MonsterAction<E> {
 const action = block.actions.find(a => a.id === id);
 if (!action) throw new RangeError(`Unknown monster action: ${id}`);
 return action;
}
function spendRecharge<E>(state: MonsterEventState, action: MonsterAction<E>): void {
 if (action.recharge) {
  if (!state.rechargeReady[action.id]) throw new RangeError('Ability has not recharged');
  state.rechargeReady[action.id] = false;
 }
}

export class SuddenEventsEngine {
 readonly rng: RNG;
 constructor(rng: RNG = secureRng) { this.rng = rng; }

 createMonster<E>(block: IMonsterStatblock<E>, inLair: boolean): MonsterEventState {
  validateMonsterStatblock(block);
  return { monsterId: block.id, hp: block.maxHitPoints, dead: false, conditions: [], inLair,
   legendaryRemaining: block.legendary?.uses ?? 0,
   resistanceRemaining: (inLair ? block.legendaryResistance?.lairUses : undefined) ?? block.legendaryResistance?.uses ?? 0,
   rechargeReady: Object.fromEntries(block.actions.filter(a => a.recharge).map(a => [a.id, true])),
   legendaryActionUses: {}, regenerationSuppressed: false, lastStartTurn: 0,
   lastLegendaryWindow: 0, lastLairRound: 0, lastLairActionId: null };
 }

 /** The Stealth total sets the DC to notice a hidden creature (Hide 2024).
  * Passive Perception meeting that DC notices it. Surprise also requires being
  * unaware combat is starting; noticing any attacker defeats a group ambush. */
 ambush(attackers: readonly { id: string; stealthTotal: number }[], defenders: readonly { id: string; passivePerception: number; awareCombatStarting: boolean }[]) {
  if (!attackers.length || !defenders.length) throw new RangeError('Ambush requires attackers and defenders');
  unique(attackers.map(a => a.id), 'attacker'); unique(defenders.map(d => d.id), 'defender');
  for (const a of attackers) { nonempty(a.id, 'Attacker id'); finite(a.stealthTotal, 'Stealth total'); }
  return defenders.map(defender => {
   nonempty(defender.id, 'Defender id'); finite(defender.passivePerception, 'Passive Perception');
   const unnoticedAttackers = attackers.filter(a => a.stealthTotal > defender.passivePerception).map(a => a.id);
   return { id: defender.id, surprised: !defender.awareCombatStarting && unnoticedAttackers.length === attackers.length, unnoticedAttackers };
  });
 }

 rollInitiative(participants: readonly InitiativeParticipant[], lairs: readonly { ownerId: string; tieOrder: number }[] = []) {
  const rolls = participants.map(p => {
   nonempty(p.id, 'Participant id'); integer(p.initiativeBonus, -MAX, MAX, 'Initiative bonus');
   const face = rollD20(this.rng, p.invisible || p.advantage, p.surprised || p.disadvantage);
   return { id: p.id, face, initiative: face + p.initiativeBonus, tieOrder: p.tieOrder };
  });
  return { rolls, order: this.initiativeOrder(rolls, lairs) };
 }

 /** Creature tieOrder is supplied by player/GM choice; never inferred from DEX. */
 initiativeOrder(participants: readonly { id: string; initiative: number; tieOrder: number }[], lairs: readonly { ownerId: string; tieOrder: number }[] = []): InitiativeEntry[] {
  unique(participants.map(p => p.id), 'participant'); unique(lairs.map(l => l.ownerId), 'lair owner');
  const order: InitiativeEntry[] = participants.map(p => ({ kind: 'creature', ...p }));
  for (const lair of lairs) {
   if (!participants.some(p => p.id === lair.ownerId)) throw new RangeError('Lair owner must participate');
   order.push({ kind: 'lair', id: lair.ownerId, initiative: 20, tieOrder: lair.tieOrder });
  }
  for (const entry of order) { nonempty(entry.id, 'Initiative id'); integer(entry.initiative, -MAX, MAX, 'Initiative total'); integer(entry.tieOrder, 0, MAX, 'Tie order'); }
  for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
   if (order[i].kind === order[j].kind && order[i].initiative === order[j].initiative && order[i].tieOrder === order[j].tieOrder) throw new RangeError('Unresolved initiative tie');
  }
  return order.sort((a, b) => b.initiative - a.initiative || (a.kind === b.kind ? a.tieOrder - b.tieOrder : a.kind === 'creature' ? -1 : 1));
 }

 startTurn<E>(block: IMonsterStatblock<E>, state: MonsterEventState, window: StartTurnWindow, healingPrevented: boolean) {
  checkState(block, state); integer(window.turnOrdinal, 1, MAX, 'Turn ordinal');
  if (window.actorId !== state.monsterId || window.turnOrdinal <= state.lastStartTurn) throw new RangeError('Wrong or replayed start-of-turn window');
  const next = structuredClone(state); next.lastStartTurn = window.turnOrdinal;
  const recharge: { actionId: string; face: number; ready: boolean }[] = [];
  const regeneration = block.traits.regeneration;
  const regenerates = !next.dead && !!regeneration && !next.regenerationSuppressed && !healingPrevented && next.hp >= regeneration.minimumHitPoints;
  const healed = regenerates ? Math.min(block.maxHitPoints - next.hp, regeneration!.hitPoints) : 0;
  if (regeneration?.diesAtZeroWithoutRegeneration && next.hp === 0 && !regenerates) next.dead = true;
  next.hp += healed; next.regenerationSuppressed = false;
  if (!next.dead) {
   next.legendaryRemaining = block.legendary?.uses ?? 0; next.legendaryActionUses = {};
   for (const action of block.actions) if (action.recharge && !next.rechargeReady[action.id]) {
    const face = rollDie(this.rng, 6), ready = face >= action.recharge.minimum && face <= action.recharge.maximum;
    next.rechargeReady[action.id] = ready; recharge.push({ actionId: action.id, face, ready });
   }
  }
  return { state: next, recharge, regeneration: { healed, died: next.dead && !state.dead } };
 }

 /** Ordinary action admission. Caller spends the combat Action/Bonus/Reaction. */
 useAction<E>(block: IMonsterStatblock<E>, state: MonsterEventState, actionId: string) {
  checkState(block, state); if (!canAct(state)) throw new RangeError('Monster cannot act');
  const action = actionOf(block, actionId), next = structuredClone(state); spendRecharge(next, action);
  return { state: next, action: structuredClone(action) };
 }

 multiattack<E>(block: IMonsterStatblock<E>, state: MonsterEventState, optionId: string) {
  checkState(block, state); if (!canAct(state)) throw new RangeError('Monster cannot act');
  const option = block.multiattack?.find(a => a.id === optionId);
  if (!option) throw new RangeError('Unknown Multiattack option');
  const next = structuredClone(state), actions: MonsterAction<E>[] = [];
  for (const attack of option.attacks) for (let i = 0; i < attack.count; i++) {
   const action = actionOf(block, attack.actionId); spendRecharge(next, action); actions.push(structuredClone(action));
  }
  return { state: next, actions };
 }

 legendaryAction<E>(block: IMonsterStatblock<E>, state: MonsterEventState, actionId: string, window: EndTurnWindow) {
  checkState(block, state); integer(window.turnOrdinal, 1, MAX, 'Turn ordinal');
  if (window.phase !== 'end-turn' || window.actorId === state.monsterId || window.turnOrdinal <= Math.max(state.lastLegendaryWindow, state.lastStartTurn) || !canAct(state)) throw new RangeError('Unavailable legendary action window');
  const option = block.legendary?.actions.find(a => a.actionId === actionId);
  if (!option || state.legendaryRemaining < option.cost) throw new RangeError('Insufficient legendary action budget or unknown option');
  const used = state.legendaryActionUses[actionId] ?? 0;
  if (option.maxUsesPerCycle !== undefined && used >= option.maxUsesPerCycle) throw new RangeError('Legendary option limit reached');
  const action = actionOf(block, actionId), next = structuredClone(state); spendRecharge(next, action);
  next.legendaryRemaining -= option.cost; next.lastLegendaryWindow = window.turnOrdinal; next.legendaryActionUses[actionId] = used + 1;
  return { state: next, action: structuredClone(action) };
 }

 lairAction<E>(block: IMonsterStatblock<E>, state: MonsterEventState, actionId: string, window: LairWindow) {
  checkState(block, state); integer(window.round, 1, MAX, 'Round');
  if (!state.inLair || !canAct(state) || window.initiativeCount !== 20 || !window.creatureTiesComplete || window.round <= state.lastLairRound) throw new RangeError('Unavailable lair window');
  const option = block.lair?.actions.find(a => a.actionId === actionId);
  if (!option || (option.cannotRepeatConsecutively && state.lastLairRound === window.round - 1 && state.lastLairActionId === actionId)) throw new RangeError('Unavailable lair option');
  const action = actionOf(block, actionId), next = structuredClone(state); spendRecharge(next, action);
  next.lastLairRound = window.round; next.lastLairActionId = actionId;
  return { state: next, action: structuredClone(action) };
 }

 legendaryResistance<E>(block: IMonsterStatblock<E>, state: MonsterEventState, save: { success: boolean }, chooseToUse: boolean) {
  checkState(block, state);
  if (save.success || !chooseToUse) return { state: structuredClone(state), success: save.success, expended: false };
  if (state.dead || state.resistanceRemaining < 1) throw new RangeError('No Legendary Resistance available');
  const next = structuredClone(state); next.resistanceRemaining--;
  return { state: next, success: true, expended: true };
 }

 rest<E>(block: IMonsterStatblock<E>, state: MonsterEventState, kind: 'short' | 'long'): MonsterEventState {
  checkState(block, state); if (kind !== 'short' && kind !== 'long') throw new RangeError('Unknown rest');
  if (state.dead || state.hp === 0) throw new RangeError('Monster cannot complete a rest');
  const next = structuredClone(state);
  for (const action of block.actions) if (action.recharge) next.rechargeReady[action.id] = true;
  if (kind === 'long') next.resistanceRemaining = (next.inLair ? block.legendaryResistance?.lairUses : undefined) ?? block.legendaryResistance?.uses ?? 0;
  return next;
 }

 packTactics<E>(block: IMonsterStatblock<E>, allies: readonly { distanceToTargetFeet: number; incapacitated: boolean; enemyOfTarget: boolean }[]): boolean {
  validateMonsterStatblock(block);
  for (const ally of allies) { finite(ally.distanceToTargetFeet, 'Distance'); if (ally.distanceToTargetFeet < 0) throw new RangeError('Negative distance'); }
  return !!block.traits.packTactics && allies.some(a => a.distanceToTargetFeet <= 5 && !a.incapacitated && a.enemyOfTarget);
 }

 savingThrow<E>(block: IMonsterStatblock<E>, ability: Ability, dc: number, context: { spell: boolean; magicalEffect: boolean; advantage: boolean; disadvantage: boolean }) {
  validateMonsterStatblock(block); integer(dc, 0, MAX, 'Save DC');
  if (!ABILITIES.includes(ability)) throw new RangeError('Unknown save ability');
  const resistance = block.traits.magicResistance;
  const magicalAdvantage = !!resistance && (context.spell || (resistance.against === 'spells-and-magical-effects' && context.magicalEffect));
  const face = rollD20(this.rng, context.advantage || magicalAdvantage, context.disadvantage), total = face + block.savingThrows[ability];
  return { face, total, success: total >= dc };
 }

 /** damageTaken is actual damage after modifiers, including any overkill. This is
  * called after HP/temp-HP resolution; it does not replace that pipeline. */
 afterDamage<E>(block: IMonsterStatblock<E>, state: MonsterEventState, damage: { hitPointsBefore: number; damageTaken: number; types: EventDamageType[]; critical: boolean }) {
  checkState(block, state); integer(damage.hitPointsBefore, 0, block.maxHitPoints, 'HP before'); integer(damage.damageTaken, 0, MAX, 'Damage taken'); damageTypes(damage.types);
  const next = structuredClone(state), regeneration = block.traits.regeneration;
  if (damage.damageTaken > 0 && regeneration && damage.types.some(t => regeneration.suppressedBy.includes(t))) next.regenerationSuppressed = true;
  let fortitude: { dc: number; face: number; total: number; success: boolean } | null = null;
  if (!next.dead && block.traits.undeadFortitude && damage.hitPointsBefore > 0 && next.hp === 0 && damage.damageTaken > 0 && !damage.critical && !damage.types.includes('radiant')) {
   const dc = 5 + damage.damageTaken, face = rollDie(this.rng, 20), total = face + block.savingThrows.con;
   fortitude = { dc, face, total, success: total >= dc }; if (fortitude.success) next.hp = 1;
  }
  return { state: next, fortitude };
 }

 /** Earliest entry on the entire polyline, even when one movement segment jumps
  * over the complete trigger box. The path stops exactly at the trigger point.
  * Detection is information, not automatic disarming; the entering step fires it. */
 moveUntilTrap<E>(path: readonly Point3[], traps: readonly MovementTrap<E>[], passivePerception: number, saveBonuses: Record<'dex' | 'con', number>) {
  if (path.length < 2) throw new RangeError('Movement path requires two points');
  for (const point of path) validatePoint(point); finite(passivePerception, 'Passive Perception');
  finite(saveBonuses.dex, 'DEX save'); finite(saveBonuses.con, 'CON save'); unique(traps.map(t => t.id), 'trap id');
  for (const trap of traps) validateTrap(trap);
  for (let segment = 1; segment < path.length; segment++) {
   const from = path[segment - 1], to = path[segment];
   const hits = traps.filter(t => t.armed && !inside(from, t)).map(trap => ({ trap, fraction: entryFraction(from, to, trap) })).filter((h): h is { trap: MovementTrap<E>; fraction: number } => h.fraction !== null);
   hits.sort((a, b) => a.fraction - b.fraction || a.trap.tieOrder - b.trap.tieOrder);
   if (hits.length > 1 && hits[0].fraction === hits[1].fraction && hits[0].trap.tieOrder === hits[1].trap.tieOrder) throw new RangeError('Unresolved simultaneous trap order');
   if (hits.length) {
    const { trap, fraction } = hits[0], point = interpolate(from, to, fraction);
    const resolution = this.resolveTrap(trap, passivePerception, saveBonuses);
    const pendingAtPosition = hits.slice(1).filter(hit => hit.fraction === fraction).map(hit => structuredClone(hit.trap));
    return { interrupted: true as const, position: point, traversed: [...path.slice(0, segment), point], remaining: [point, ...path.slice(segment)],
     traps: traps.map(t => ({ ...structuredClone(t), armed: t.id === trap.id && trap.singleUse ? false : t.armed })),
     trigger: resolution.trigger, pendingAtPosition };
   }
  }
  return { interrupted: false as const, position: { ...path.at(-1)! }, traversed: structuredClone(path), remaining: [] as Point3[], traps: structuredClone(traps), trigger: null, pendingAtPosition: [] as MovementTrap<E>[] };
 }

 /** Resolve returned coincident triggers before resuming movement. A single step
  * can enter several zones at once; none is discarded when the path is paused. */
 resolveTrap<E>(trap: MovementTrap<E>, passivePerception: number, saveBonuses: Record<'dex' | 'con', number>) {
  validateTrap(trap); finite(passivePerception, 'Passive Perception');
  finite(saveBonuses.dex, 'DEX save'); finite(saveBonuses.con, 'CON save');
  if (!trap.armed) throw new RangeError('Trap is not armed');
  const face = rollDie(this.rng, 20), total = face + saveBonuses[trap.save.ability];
  return { trap: { ...structuredClone(trap), armed: !trap.singleUse },
   trigger: { trapId: trap.id, detected: passivePerception >= trap.detectionDC, effect: structuredClone(trap.effect),
    save: { ability: trap.save.ability, dc: trap.save.dc, face, total, success: total >= trap.save.dc } } };
 }

 /** v8 unstable-zone overload: after a cast, d20==1 -> a real d100 table.
  * The setting MUST supply complete effect data and its typed rules resolver.
  * No substitute table is synthesized, even if the trigger would not fire. */
 wildMagic<E, Result>(unstableZone: boolean, table: WildMagicTable<E>, resolve: (effect: E, rng: RNG) => Result) {
  validateWildMagicTable(table);
  if (typeof resolve !== 'function') throw new RangeError('Wild Magic effect resolver is required');
  if (!unstableZone) return { triggered: false as const, triggerFace: null, percentile: null, effect: null, result: null };
  const triggerFace = rollDie(this.rng, 20);
  if (triggerFace !== 1) return { triggered: false as const, triggerFace, percentile: null, effect: null, result: null };
  const percentile = rollDie(this.rng, 100), entry = table.entries.find(e => percentile >= e.minimum && percentile <= e.maximum)!;
  const effect = structuredClone(entry.effect), result = resolve(effect, this.rng);
  return { triggered: true as const, triggerFace, percentile, effect, result };
 }

 /** v8: milestones reached in rounds 1/2 remain pending; on round 3+ they fire
  * once, including crossed intermediate milestones. Effects remain setting data. */
 advanceThreatClock<E>(clock: ThreatClock<E>, round: number, segmentsAdded: number) {
  nonempty(clock.id, 'Clock id'); integer(clock.segments, 1, MAX, 'Clock segments'); integer(clock.filled, 0, clock.segments, 'Filled segments');
  integer(round, 1, MAX, 'Round'); integer(segmentsAdded, 0, MAX, 'Segments added');
  unique(clock.milestones.map(m => String(m.segment)), 'clock milestone'); unique(clock.firedSegments.map(String), 'fired milestone');
  for (const m of clock.milestones) { integer(m.segment, 1, clock.segments, 'Milestone'); if (m.effect === undefined || m.effect === null) throw new RangeError('Milestone effect data is required'); }
  for (const segment of clock.firedSegments) if (!clock.milestones.some(m => m.segment === segment) || segment > clock.filled) throw new RangeError('Invalid fired milestone');
  const next = structuredClone(clock); next.filled = Math.min(clock.segments, clock.filled + segmentsAdded);
  const fired = round < 3 ? [] : next.milestones.filter(m => m.segment <= next.filled && !next.firedSegments.includes(m.segment)).sort((a, b) => a.segment - b.segment);
  next.firedSegments.push(...fired.map(m => m.segment));
  return { clock: next, events: structuredClone(fired) };
 }
}

function validatePoint(point: Point3): void { finite(point.x, 'x'); finite(point.y, 'y'); finite(point.z, 'z'); }
function validateTrap<E>(trap: MovementTrap<E>): void {
 nonempty(trap.id, 'Trap id'); validatePoint(trap.minimum); validatePoint(trap.maximum);
 for (const axis of ['x','y','z'] as const) if (trap.minimum[axis] > trap.maximum[axis]) throw new RangeError('Inverted trigger bounds');
 integer(trap.detectionDC, 0, MAX, 'Detection DC'); integer(trap.save.dc, 0, MAX, 'Trap save DC'); integer(trap.tieOrder, 0, MAX, 'Trap tie order');
 if (!['dex','con'].includes(trap.save.ability) || trap.effect === undefined || trap.effect === null) throw new RangeError('Trap save/effect data is required');
}
function inside(point: Point3, box: { minimum: Point3; maximum: Point3 }): boolean {
 return (['x','y','z'] as const).every(axis => point[axis] >= box.minimum[axis] && point[axis] <= box.maximum[axis]);
}
function interpolate(a: Point3, b: Point3, t: number): Point3 {
 return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}
function entryFraction(a: Point3, b: Point3, box: { minimum: Point3; maximum: Point3 }): number | null {
 let enter = 0, leave = 1;
 for (const axis of ['x','y','z'] as const) {
  const delta = b[axis] - a[axis];
  if (delta === 0) { if (a[axis] < box.minimum[axis] || a[axis] > box.maximum[axis]) return null; }
  else {
   const one = (box.minimum[axis] - a[axis]) / delta, two = (box.maximum[axis] - a[axis]) / delta;
   enter = Math.max(enter, Math.min(one, two)); leave = Math.min(leave, Math.max(one, two));
   if (enter > leave) return null;
  }
 }
 return enter;
}
export function validateWildMagicTable<E>(table: WildMagicTable<E>): void {
 if (!table || !Array.isArray(table.entries)) throw new RangeError('An actual complete Wild Magic table is required');
 nonempty(table.id, 'Wild Magic table id'); nonempty(table.source, 'Wild Magic table source');
 const covered = new Set<number>();
 for (const entry of table.entries) {
  integer(entry.minimum, 1, 100, 'Table minimum'); integer(entry.maximum, entry.minimum, 100, 'Table maximum');
  if (entry.effect === undefined || entry.effect === null) throw new RangeError('Wild Magic effect data is required');
  for (let n = entry.minimum; n <= entry.maximum; n++) { if (covered.has(n)) throw new RangeError('Overlapping Wild Magic ranges'); covered.add(n); }
 }
 if (covered.size !== 100) throw new RangeError('Wild Magic table must cover every d100 result');
}
