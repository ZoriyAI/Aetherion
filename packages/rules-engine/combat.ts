import { computeMovementCostFeet2024, resolveHideAction2024, computeJumpDistances2024 } from '../../engine/world_physics_environment_v14.ts';
import { randomInt } from 'node:crypto';
import {
 ACTIONS, conditionEffects, deathSave, effectiveConditions, exhaustionPenalty, initiative,
 modifier, movementSpeed, proficiency, resolveAbilityCheck, rollD20,
 type Condition, type DeathState, type RNG, type Skill,
} from './index.ts';

/** v8 docs00/15 and PHB 2024 Rules Glossary. This module owns turn admission;
 * damage, spells, world objects and sudden events resolve through server adapters.
 * Reaction windows can interrupt any phase, including the owner's own turn.
 */
const secureRng: RNG = (min, max) => randomInt(min, max + 1);
export const COMBAT_PHASES = ['initiative', 'start', 'movement', 'action', 'bonus-object', 'reaction', 'end'] as const;
export type CombatPhase = typeof COMBAT_PHASES[number];
export type CoreAction = typeof ACTIONS[number] | 'Escape';
export type Combatant = {
 id: string; side: string; dexterity: number; strength: number; speed: number;
 hp: number; maxHp: number; conditions: Condition[]; exhaustion: number;
 reactionAvailable: boolean; death: DeathState; stable: boolean; dead: boolean;
 attacksPerAction: number; bonusActions: string[]; bonusActionGrants: Record<string, CoreAction[]>; reactionFeatures: string[];
 stealthBonus: number; checkBonuses: Partial<Record<Skill, number>>;
 initiativeGroup?: string; initiativeBonus?: number; alertLevel?: number; surprised?: boolean; initiativeAdvantage?: boolean; initiativeDisadvantage?: boolean; concentrating?: string | null;
 hidden?: { dc: number; grantsInvisible: boolean } | null;
 dodge?: boolean; disengaged?: boolean;
 readied?: ReadiedResponse | null;
 /** Remaining uses granted by the character's Fighter feature; rests restore externally. */
 actionSurgeUses?: number;
};
export type InitiativeEntry = { actorId: string; face: number; total: number; surprised: boolean };
export type TurnLedger = {
 action: CoreAction | null; bonusAction: string | null; freeObject: string | null;
 movementSpent: number; dashCount: number; attacksRemaining: number; attacksMade: number;
 actionSurge?: CoreAction | null;
};
export type CombatEvent = {
 sequence: number; round: number; turn: number; actorId: string; phase: CombatPhase;
 kind: string; detail: unknown;
};
export type HelpBenefit = { helperId: string; allyId?: string; targetId?: string; skill?: Skill; tool?: string };
export type ReadiedResponse = {
 trigger: string;
 response: { kind: 'move' } | { kind: 'action'; intent: Exclude<ActionIntent, { action: 'Ready' }>; targetId?: string; payload?: unknown }
  | { kind: 'spell'; spellId: string; slotSpent: boolean };
};
export type ReactionWindow = {
 id: string; trigger: string; eligible: string[]; responded: string[];
 timing: 'before' | 'after'; resumePhase: CombatPhase;
 opportunity?: { moverId: string; attackerId: string };
};
export type CombatState = {
 round: number; turn: number; activeIndex: number; phase: CombatPhase;
 initiative: InitiativeEntry[]; actors: Record<string, Combatant>; ledger: TurnLedger;
 slotSpentBy: string[]; help: HelpBenefit[]; windows: ReactionWindow[]; events: CombatEvent[];
 started: boolean;
};
export type ActionResolution = { kind: string; detail: unknown };
export type ResolutionContext = {
 state: CombatState; actor: Combatant; rng: RNG; targetId?: string; payload?: unknown;
 /** Ready's Attack response grants one attack: Extra Attack applies on your own turn. */
 attackCount: number; readied?: boolean; helpAdvantage: boolean;
};
export type CombatAdapters = {
 /** Queued attacks consume Help when their actual d20 is rolled, including spell attacks. */
 deferAttackHelpConsumption?: boolean;
 attack?: (context: ResolutionContext) => ActionResolution;
 magic?: (context: ResolutionContext) => ActionResolution;
 utilize?: (context: ResolutionContext) => ActionResolution;
 /** Non-spell feature reactions retain the same admission and whitelist checks. */
 reactionFeature?: (context: ResolutionContext & {feature:string}) => ActionResolution | undefined;
 prepareSpell?: (context: ResolutionContext & { spellId: string; slotSpent: boolean }) => ActionResolution;
 releaseSpell?: (context: ResolutionContext & { spellId: string }) => ActionResolution;
 startTurn?: (context: ResolutionContext) => ActionResolution[];
 endTurn?: (context: ResolutionContext) => ActionResolution[];
};
export type CheckAction = { action: 'Search' | 'Study'; skill: Skill; dc: number; advantage?: boolean; disadvantage?: boolean; targetId?: string };
export type ActionIntent =
 | { action: 'Attack' }
 | { action: 'Magic'; payload: unknown; slotSpent: boolean; verbal?: boolean }
 | { action: 'Utilize'; payload: unknown }
 | { action: 'Dash' | 'Disengage' | 'Dodge' }
 | { action: 'Hide'; heavilyObscured: boolean; cover: 'none' | 'half' | 'three-quarters' | 'total'; outsideEnemySight: boolean; advantage?: boolean; disadvantage?: boolean }
 | CheckAction
 | { action: 'Influence'; skill: 'deception' | 'intimidation' | 'performance' | 'persuasion' | 'animalHandling'; targetIntelligence: number; attitude: 'friendly' | 'indifferent' | 'hostile'; willingness: 'willing' | 'unwilling' | 'hesitant'; dc?: number; advantage?: boolean; disadvantage?: boolean }
 | { action: 'Help'; allyId: string; assistancePossible: boolean; kind: 'check'; proficient: boolean; skill?: Skill; tool?: string }
 | { action: 'Help'; allyId?: string; assistancePossible: boolean; kind: 'attack'; targetId: string; targetDistance: number }
 | { action: 'Ready'; trigger: string; response: ReadiedResponse['response']; verbal?: boolean };
export type MoveIntent = {
 feet: number; difficultTerrain?: boolean; climbing?: boolean; swimming?: boolean;
 crawling?: boolean; squeezing?: boolean; hasClimbSpeed?: boolean; hasSwimSpeed?: boolean;
 approachesFearSource?: boolean;
};
export type OpportunityContext = {
 moverId: string; attackerId: string; distanceBefore: number; distanceAfter: number; reach: number;
 canSeeMover: boolean; movement: 'speed' | 'action' | 'bonus' | 'reaction' | 'forced' | 'teleport';
};
const emptyLedger = (): TurnLedger => ({ action: null, bonusAction: null, freeObject: null, movementSpent: 0, dashCount: 0, attacksRemaining: 0, attacksMade: 0, actionSurge: null });
function number(value: number, name: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
 if (!Number.isFinite(value) || value < min || value > max) throw new RangeError(`Invalid ${name}`);
 return value;
}
function integer(value: number, name: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
 number(value, name, min, max); if (!Number.isSafeInteger(value)) throw new RangeError(`Invalid ${name}`); return value;
}
function text(value: string, name: string): string {
 if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing ${name}`); return value;
}
export function makeCombatant(input: Pick<Combatant, 'id' | 'side' | 'dexterity' | 'strength' | 'speed' | 'hp' | 'maxHp'> & Partial<Omit<Combatant, 'id' | 'side' | 'dexterity' | 'strength' | 'speed' | 'hp' | 'maxHp'>>): Combatant {
 text(input.id, 'actor id'); text(input.side, 'side'); modifier(input.dexterity); modifier(input.strength);
 integer(input.maxHp, 'max HP', 1); integer(input.hp, 'HP', 0, input.maxHp); integer(input.speed, 'speed');
 const actor: Combatant = { conditions: [], exhaustion: 0, reactionAvailable: true, death: { success: 0, failure: 0 }, stable: false, dead: false,
  attacksPerAction: 1, bonusActions: [], bonusActionGrants: {}, reactionFeatures: [], stealthBonus: 0, checkBonuses: {}, ...structuredClone(input) };
 effectiveConditions(actor.conditions); exhaustionPenalty(actor.exhaustion); integer(actor.attacksPerAction, 'attacks per action', 1, 100);
 if (actor.initiativeGroup !== undefined) {
  text(actor.initiativeGroup, 'monster initiative group');
  if (actor.side !== 'enemy') throw new RangeError('Player Characters roll Initiative individually');
 }
 if (actor.initiativeBonus !== undefined) {
  integer(actor.initiativeBonus, 'printed initiative bonus', -100, 100);
  if (actor.alertLevel !== undefined) throw new RangeError('Printed initiative already includes proficiency');
 }
 if (actor.alertLevel !== undefined) proficiency(actor.alertLevel);
 if (actor.actionSurgeUses !== undefined) integer(actor.actionSurgeUses, 'Action Surge uses', 0, 2);
 if (actor.exhaustion === 6) actor.dead = true;
 return actor;
}
export function rollCombatInitiative(actors: readonly Combatant[], rng: RNG = secureRng): InitiativeEntry[] {
 // PHB 2024, Combat / Initiative. Share the opening roll, never a
 // turn ledger. Different surprise or roll circumstances split the group.
 const shared = new Map<string, InitiativeEntry>();
 return actors.map(actor => {
  const key = actor.side === 'enemy' && actor.initiativeGroup ? JSON.stringify([
   actor.initiativeGroup, actor.dexterity, actor.initiativeBonus, actor.alertLevel, actor.exhaustion,
   !!actor.surprised, !!actor.initiativeAdvantage, !!actor.initiativeDisadvantage, [...actor.conditions].sort()
  ]) : undefined;
  const prior = key && shared.get(key);
  if (prior) return { ...prior, actorId: actor.id };
  const roll = initiative(rng, actor.dexterity, { surprised: actor.surprised, advantage: actor.initiativeAdvantage, disadvantage: actor.initiativeDisadvantage, conditions: actor.conditions, exhaustion: actor.exhaustion });
  const entry = { actorId: actor.id, face: roll.face, total: roll.total + (actor.initiativeBonus !== undefined ? actor.initiativeBonus - modifier(actor.dexterity) : actor.alertLevel === undefined ? 0 : proficiency(actor.alertLevel)), surprised: actor.surprised ?? false };
  if (key) shared.set(key, entry);
  return entry;
 });
}
/** Ties require an explicit player/GM decision, never an invented Dexterity tiebreaker. */
export function orderCombatInitiative(entries: readonly InitiativeEntry[], tieOrder: readonly string[] = []): InitiativeEntry[] {
 const rank = new Map(tieOrder.map((id, i) => [id, i]));
 if (rank.size !== tieOrder.length) throw new Error('Duplicate initiative tie decision');
 const ids = new Set<string>();
 for (const entry of entries) { text(entry.actorId, 'actor id'); integer(entry.face, 'initiative die', 1, 20); number(entry.total, 'initiative total', -1000); if (ids.has(entry.actorId)) throw new Error('Duplicate initiative actor'); ids.add(entry.actorId); }
 for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) {
  if (entries[i].total === entries[j].total && (!rank.has(entries[i].actorId) || !rank.has(entries[j].actorId))) throw new Error('Initiative tie requires player or GM order');
 }
 return structuredClone([...entries]).sort((a, b) => b.total - a.total || rank.get(a.actorId)! - rank.get(b.actorId)!);
}
export function createCombatState(actors: readonly Combatant[], rng: RNG = secureRng, tieOrder: readonly string[] = []): CombatState {
 if (!actors.length || new Set(actors.map(a => a.id)).size !== actors.length) throw new Error('Combat requires unique participants');
 const validated = actors.map(makeCombatant);
 return { round: 1, turn: 0, activeIndex: 0, phase: 'initiative', initiative: orderCombatInitiative(rollCombatInitiative(validated, rng), tieOrder),
  actors: Object.fromEntries(validated.map(a => [a.id, a])), ledger: emptyLedger(), slotSpentBy: [], help: [], windows: [], events: [], started: false };
}
export function combatDodgeBenefits(actor: Combatant, canSeeAttacker: boolean) {
 const active = !!actor.dodge && !actor.dead && conditionEffects(actor.conditions, actor.exhaustion).canAct && movementSpeed(actor.speed, actor.conditions, actor.exhaustion) > 0;
 return { attackDisadvantage: active && canSeeAttacker, dexteritySaveAdvantage: active };
}
/** Attack Help belongs to the distracted enemy, not a preselected beneficiary.
 * The helper never benefits from their own distraction. The next allied attack
 * consumes all applicable sources even when another cause cancels Advantage.
 * startTurn already expires each helper's benefits at that helper's next start.
 */
export function attackHelpAvailable(state: CombatState, actorId: string, targetId: string): boolean {
 const actor=state.actors[actorId],target=state.actors[targetId];
 if(!actor||!target)throw new Error('Unknown Help attack participants');
 return actor.side!==target.side&&state.help.some(h=>h.targetId===targetId&&h.helperId!==actorId&&state.actors[h.helperId]?.side===actor.side);
}
export function consumeAttackHelp(state: CombatState, actorId: string, targetId: string): boolean {
 const available=attackHelpAvailable(state,actorId,targetId);
 if(available)state.help=state.help.filter(h=>!(h.targetId===targetId&&h.helperId!==actorId&&state.actors[h.helperId]?.side===state.actors[actorId].side));
 return available;
}
export function opportunityProvoked(state: CombatState, context: OpportunityContext): boolean {
 const attacker = state.actors[context.attackerId], mover = state.actors[context.moverId];
 if (!attacker || !mover || attacker.id === mover.id) throw new Error('Unknown opportunity participants');
 for (const [name, value] of Object.entries({ distanceBefore: context.distanceBefore, distanceAfter: context.distanceAfter, reach: context.reach })) number(value, name);
 return attacker.side !== mover.side && !attacker.dead && attacker.reactionAvailable && conditionEffects(attacker.conditions, attacker.exhaustion).canReact &&
  !mover.disengaged && context.canSeeMover && context.movement !== 'forced' && context.movement !== 'teleport' &&
  context.distanceBefore <= context.reach && context.distanceAfter > context.reach;
}

export class CombatTurnEngine {
 private current: CombatState;
 private readonly rng: RNG;
 private readonly adapters: CombatAdapters;
 constructor(state: CombatState, rng: RNG = secureRng, adapters: CombatAdapters = {}) {
  this.current = structuredClone(state); this.rng = rng; this.adapters = adapters;
 }
 snapshot(): CombatState { return structuredClone(this.current); }
 get activeActorId(): string { return this.current.initiative[this.current.activeIndex].actorId; }
 private actor(state: CombatState, actorId: string): Combatant {
  const actor = state.actors[actorId]; if (!actor) throw new Error('Unknown combat participant'); return actor;
 }
 private event(state: CombatState, actorId: string, kind: string, detail: unknown): void {
  state.events.push({ sequence: state.events.length + 1, round: state.round, turn: state.turn, actorId, phase: state.phase, kind, detail: structuredClone(detail) });
 }
 /** Failed admission/resolution never partially spends an action, movement or slot. */
 private change<T>(operation: (state: CombatState) => T): T {
  const draft = structuredClone(this.current); const result = operation(draft); this.current = draft; return result;
 }
 private active(state: CombatState, actorId: string, canAct = true): Combatant {
  if (!state.started || state.phase === 'end') throw new Error('Turn is not open');
  if (state.windows.length) throw new Error('Resolve reaction window first');
  if (state.initiative[state.activeIndex].actorId !== actorId) throw new Error('Not this participant’s turn');
  const actor = this.actor(state, actorId);
  if (canAct && (actor.dead || !conditionEffects(actor.conditions, actor.exhaustion).canAct)) throw new Error('Participant cannot act');
  return actor;
 }
 private spendSlot(state: CombatState, actorId: string): void {
  if (state.slotSpentBy.includes(actorId)) throw new Error('Only one spell slot expenditure per turn'); state.slotSpentBy.push(actorId);
 }
 private breakHidden(state: CombatState, actor: Combatant, reason: string): void {
  if (!actor.hidden) return;
  if (actor.hidden.grantsInvisible) actor.conditions = actor.conditions.filter(c => c !== 'Invisible');
  actor.hidden = null; this.event(state, actor.id, 'hidden-ended', { reason });
 }
 private context(state: CombatState, actor: Combatant, payload?: unknown, targetId?: string, readied = false): ResolutionContext {
  return { state, actor, rng: this.rng, payload, targetId, attackCount: readied ? 1 : actor.attacksPerAction, readied, helpAdvantage: targetId !== undefined && attackHelpAvailable(state,actor.id,targetId) };
 }
 private resolve(state: CombatState, actor: Combatant, action: 'Attack' | 'Magic' | 'Utilize', payload?: unknown, targetId?: string, readied = false): ActionResolution {
  const adapter = action === 'Attack' ? this.adapters.attack : action === 'Magic' ? this.adapters.magic : this.adapters.utilize;
  if (!adapter) throw new Error(`Server ${action} resolver is required`);
  const result = adapter(this.context(state, actor, payload, targetId, readied));
  text(result.kind, 'resolution kind');
  if (action === 'Attack' && targetId !== undefined && !this.adapters.deferAttackHelpConsumption) consumeAttackHelp(state,actor.id,targetId);
  this.event(state, actor.id, result.kind, result.detail); return result;
 }
 startTurn(): void {
  this.change(state => {
   if (state.windows.length) throw new Error('Unresolved reaction window');
   if (state.started && state.phase !== 'end') throw new Error('Current turn has not ended');
   if (state.started) { state.activeIndex = (state.activeIndex + 1) % state.initiative.length; if (state.activeIndex === 0) state.round++; }
   state.turn++; state.started = true; state.phase = 'start'; state.ledger = emptyLedger(); state.slotSpentBy = [];
   const actor = this.actor(state, state.initiative[state.activeIndex].actorId);
   actor.reactionAvailable = true; actor.dodge = false; actor.disengaged = false;
   state.help = state.help.filter(h => h.helperId !== actor.id);
   if (actor.readied?.response.kind === 'spell' && actor.concentrating === `ready:${actor.readied.response.spellId}`) actor.concentrating = null;
   actor.readied = null;
   const effects = conditionEffects(actor.conditions, actor.exhaustion); if (!effects.canConcentrate || actor.dead) actor.concentrating = null;
   this.event(state, actor.id, 'turn-start', null);
   if (!actor.dead && !actor.stable && actor.hp === 0 && effectiveConditions(actor.conditions).includes('Unconscious')) {
    const face = rollD20(this.rng); const result = deathSave(face, actor.death, actor.exhaustion);
    actor.death = { success: result.success, failure: result.failure }; actor.stable = result.stable; actor.dead = result.dead;
    if (result.revived) { actor.hp = 1; actor.conditions = [...new Set([...actor.conditions.filter(c => c !== 'Unconscious'), 'Prone' as Condition])]; }
    this.event(state, actor.id, 'death-save', { face, ...result });
   }
   for (const result of this.adapters.startTurn?.(this.context(state, actor)) ?? []) this.event(state, actor.id, result.kind, result.detail);
  });
 }
 endTurn(actorId: string): void {
  this.change(state => {
   const actor = this.active(state, actorId, false); state.phase = 'end';
   for (const result of this.adapters.endTurn?.(this.context(state, actor)) ?? []) this.event(state, actor.id, result.kind, result.detail);
   for (const participant of Object.values(state.actors)) participant.disengaged = false; this.event(state, actor.id, 'turn-end', null);
  });
 }
 movementRemaining(actorId = this.activeActorId): number {
  const actor = this.actor(this.current, actorId); const speed = movementSpeed(actor.speed, actor.conditions, actor.exhaustion);
  return Math.max(0, speed * (1 + this.current.ledger.dashCount) - this.current.ledger.movementSpent);
 }
 move(actorId: string, intent: MoveIntent): number {
  return this.change(state => {
   const actor = this.active(state, actorId, false); if (actor.dead) throw new Error('Dead participant cannot move');
   number(intent.feet, 'movement', 0); const speed = movementSpeed(actor.speed, actor.conditions, actor.exhaustion);
   if (intent.approachesFearSource && effectiveConditions(actor.conditions).includes('Frightened')) throw new Error('Cannot willingly approach fear source');
   const extraMode = !!intent.climbing && !intent.hasClimbSpeed || !!intent.swimming && !intent.hasSwimSpeed;
   const cost = computeMovementCostFeet2024(intent.feet, !!intent.difficultTerrain, extraMode, !!intent.squeezing)
    + (intent.crawling || actor.conditions.includes('Prone') ? intent.feet : 0);
   if (cost > speed * (1 + state.ledger.dashCount) - state.ledger.movementSpent) throw new Error('Insufficient movement');
   state.phase = 'movement'; state.ledger.movementSpent += cost;
   this.event(state, actorId, 'movement', { ...intent, cost, attacksMade: state.ledger.attacksMade }); return cost;
  });
 }
 standUp(actorId: string): void {
  this.change(state => {
   const actor = this.active(state, actorId, false); if (!actor.conditions.includes('Prone')) throw new Error('Participant is not Prone');
   const speed = movementSpeed(actor.speed, actor.conditions, actor.exhaustion), cost = speed / 2;
   if (!speed || cost > speed * (1 + state.ledger.dashCount) - state.ledger.movementSpent) throw new Error('Insufficient movement to stand');
   state.phase = 'movement'; state.ledger.movementSpent += cost; actor.conditions = actor.conditions.filter(c => c !== 'Prone'); this.event(state, actorId, 'stand-up', { cost });
  });
 }
 jump(actorId: string, kind: 'long' | 'high', feet: number, runningStartFeet: number): void {
  const actor = this.actor(this.current, actorId); number(runningStartFeet, 'running start');
  if (actor.dead || actor.conditions.includes('Prone')) throw new Error('Cannot jump');
  const result = computeJumpDistances2024(actor.strength, modifier(actor.strength), runningStartFeet >= 10);
  const maximum = kind === 'long' ? result.longJumpFeet : result.highJumpFeet;
  if (number(feet, 'jump distance', 1) > maximum) throw new Error('Jump exceeds Strength limit');
  // Run-up and flight are one declaration. A rejected jump spends neither.
  this.move(actorId, { feet: runningStartFeet + feet });
 }
 takeAction(actorId: string, intent: ActionIntent): ActionResolution | null {
  return this.change(state => {
   const actor = this.active(state, actorId); if (state.ledger.action !== null) throw new Error('Action already spent');
   if (!ACTIONS.includes(intent.action)) throw new Error('Unknown core action');
   state.phase = 'action'; state.ledger.action = intent.action;
   const result = this.executeAction(state, actor, intent);
   this.event(state, actorId, 'action', { action: intent.action }); return result;
  });
 }
 /** PHB 2024: one additional non-Magic action, at most once on your turn.
  * Ready spell preparation casts now, so it cannot bypass the Magic restriction.
  */
 actionSurge(actorId: string, intent: ActionIntent): ActionResolution | null {
  return this.change(state => {
   const actor = this.active(state, actorId);
   if (!actor.actionSurgeUses) throw new Error('No Action Surge use available');
   if (state.ledger.actionSurge != null) throw new Error('Action Surge already used this turn');
   if (!ACTIONS.includes(intent.action)) throw new Error('Unknown core action');
   if (intent.action === 'Magic' || (intent.action === 'Ready' && (intent.response.kind === 'spell'
    || (intent.response.kind === 'action' && intent.response.intent.action === 'Magic')))) throw new Error('Action Surge cannot take Magic or Ready Magic');
   actor.actionSurgeUses--; state.ledger.actionSurge = intent.action; state.phase = 'action';
   const result = this.executeAction(state, actor, intent);
   this.event(state, actorId, 'action-surge', { action: intent.action }); return result;
  });
 }
 private check(state: CombatState, actor: Combatant, skill: Skill, dc: number, advantage = false, disadvantage = false): ActionResolution {
  number(dc, 'DC'); const effects = conditionEffects(actor.conditions, actor.exhaustion);
  const helper = state.help.find(h => h.allyId === actor.id && h.skill === skill);
  const face = rollD20(this.rng, advantage || !!helper, disadvantage || effects.abilityCheckDisadvantage);
  const bonus = (skill === 'stealth' ? actor.stealthBonus : actor.checkBonuses[skill]);
  if (bonus === undefined) throw new Error(`Missing server skill bonus: ${skill}`);
  const result = resolveAbilityCheck(face, bonus - exhaustionPenalty(actor.exhaustion), dc, actor.conditions);
  if (helper) state.help = state.help.filter(h => !(h.allyId === actor.id && h.skill === skill));
  return { kind: 'ability-check', detail: { skill, dc, ...result } };
 }
 private executeAction(state: CombatState, actor: Combatant, intent: ActionIntent): ActionResolution | null {
  switch (intent.action) {
   case 'Attack': state.ledger.attacksRemaining += actor.attacksPerAction; return null;
   case 'Magic': if (intent.slotSpent) this.spendSlot(state, actor.id); if (intent.verbal) this.breakHidden(state, actor, 'verbal-spell'); return this.resolve(state, actor, 'Magic', intent.payload);
   case 'Utilize': return this.resolve(state, actor, 'Utilize', intent.payload);
   case 'Dash': state.ledger.dashCount++; return null;
   case 'Disengage': actor.disengaged = true; return null;
   case 'Dodge': actor.dodge = true; return null;
   case 'Hide': {
    if (!(intent.heavilyObscured || intent.cover === 'three-quarters' || intent.cover === 'total') || !intent.outsideEnemySight) throw new Error('Hide requires concealment and no enemy line of sight');
    const result = this.check(state, actor, 'stealth', 15, intent.advantage, intent.disadvantage); const detail = result.detail as { total: number; success: boolean };
    const hide = resolveHideAction2024(true,detail.total);
    if (hide.gainedInvisible) { const alreadyInvisible = actor.conditions.includes('Invisible'); actor.conditions = [...new Set([...actor.conditions, 'Invisible' as Condition])]; actor.hidden = { dc: hide.searchDcToFind, grantsInvisible: actor.hidden?.grantsInvisible ?? !alreadyInvisible }; }
    this.event(state, actor.id, result.kind, result.detail); return result;
   }
   case 'Search': case 'Study': {
    const allowed: readonly Skill[] = intent.action === 'Search' ? ['insight', 'medicine', 'perception', 'survival'] : ['arcana', 'history', 'investigation', 'nature', 'religion'];
    if (!allowed.includes(intent.skill)) throw new Error('Skill does not match Search or Study');
    let dc = intent.dc; const target = intent.targetId ? this.actor(state, intent.targetId) : undefined;
    if (target?.hidden && intent.skill === 'perception') dc = target.hidden.dc;
    const result = this.check(state, actor, intent.skill, dc, intent.advantage, intent.disadvantage);
    if (target?.hidden && intent.action === 'Search' && intent.skill === 'perception' && (result.detail as { success: boolean }).success) this.breakHidden(state, target, 'found');
    this.event(state, actor.id, result.kind, result.detail); return result;
   }
   case 'Influence': {
    number(intent.targetIntelligence, 'target Intelligence', 1, 30);
    const result: ActionResolution = intent.willingness === 'hesitant' ? this.check(state, actor, intent.skill, intent.dc ?? Math.max(15, intent.targetIntelligence), intent.advantage || intent.attitude === 'friendly', intent.disadvantage || intent.attitude === 'hostile') : { kind: 'influence', detail: { success: intent.willingness === 'willing', rollRequired: false } };
    this.event(state, actor.id, result.kind, result.detail); return result;
   }
   case 'Help': {
    if (!intent.assistancePossible) throw new Error('Help requires possible assistance');
    if (intent.kind === 'attack') {
     const target=this.actor(state,intent.targetId);
     if(target.side===actor.side)throw new Error('Help attack requires an enemy');
     if(intent.allyId!==undefined){const ally=this.actor(state,intent.allyId);if(ally.id===actor.id||ally.side!==actor.side)throw new Error('Help requires an eligible ally');}
     if (number(intent.targetDistance, 'Help distance') > 5) throw new Error('Help attack target must be within 5 feet');
     state.help.push({helperId:actor.id,targetId:target.id});
    }
    else {
     const ally=this.actor(state,intent.allyId);if(ally.id===actor.id||ally.side!==actor.side)throw new Error('Help requires an eligible ally');
     if (!intent.proficient || (!intent.skill && !intent.tool)) throw new Error('Help requires a skill or tool proficiency'); state.help.push({ helperId: actor.id, allyId: ally.id, ...(intent.skill ? { skill: intent.skill } : { tool: text(intent.tool!, 'tool') }) });
    }
    return null;
   }
   case 'Ready': {
    text(intent.trigger, 'perceivable Ready trigger');
    if (intent.response.kind === 'action' && intent.response.intent.action === 'Magic' && intent.response.intent.slotSpent) throw new Error('Readied spells must spend resources during spell preparation');
    const ready: ReadiedResponse = { trigger: intent.trigger, response: structuredClone(intent.response) };
    if (intent.response.kind === 'spell') {
     if (!this.adapters.prepareSpell || !this.adapters.releaseSpell) throw new Error('Readied spell requires prepare and release server resolvers');
     if (intent.response.slotSpent) this.spendSlot(state, actor.id);
     if (intent.verbal) this.breakHidden(state, actor, 'verbal-spell');
     const result = this.adapters.prepareSpell({ ...this.context(state, actor), spellId: intent.response.spellId, slotSpent: intent.response.slotSpent });
     this.event(state, actor.id, result.kind, result.detail); actor.concentrating = `ready:${intent.response.spellId}`;
    }
    actor.readied = ready; return null;
   }
  }
 }
 attack(actorId: string, targetId: string, payload: unknown): ActionResolution {
  return this.change(state => {
   const actor = this.active(state, actorId); this.actor(state, targetId);
   if (state.ledger.attacksRemaining <= 0) throw new Error('No attacks remaining');
   state.phase = 'action'; state.ledger.attacksRemaining--; state.ledger.attacksMade++;
   // The resolver sees Invisible for this roll; Hide ends immediately after the attack roll.
   const result = this.resolve(state, actor, 'Attack', payload, targetId); this.breakHidden(state, actor, 'attack-roll'); return result;
  });
 }
 /** A save-based Unarmed Strike replaces one attack without an attack roll.
  * It neither consumes attack Help nor ends Hide's attack-roll benefit. */
 replaceAttack(actorId: string, targetId: string, payload: unknown): ActionResolution {
  return this.change(state => {
   const actor = this.active(state, actorId); this.actor(state, targetId);
   if (state.ledger.attacksRemaining <= 0) throw new Error('No attacks remaining');
   state.phase = 'action'; state.ledger.attacksRemaining--; state.ledger.attacksMade++;
   if (!this.adapters.attack) throw new Error('Attack replacement requires its rules adapter');
   const result = this.adapters.attack({...this.context(state, actor, payload, targetId), helpAdvantage:false});
   this.event(state, actorId, result.kind, result.detail); return result;
  });
 }
 /** Escaping a grapple costs an Action, with no Attack or Utilize semantics. */
 takeSpecialAction(actorId: string, action: 'Escape', payload: unknown): void {
  this.change(state => {
   this.active(state, actorId);
   if(action!=='Escape'||state.ledger.action!==null)throw new Error('Special action unavailable');
   state.ledger.action=action;state.phase='action';
   this.event(state,actorId,'special-action',{action,payload});
  });
 }
 bonusAction(actorId: string, feature: string, options: { slotSpent?: boolean; action?: ActionIntent; payload?: unknown; verbal?: boolean } = {}): ActionResolution | null {
  return this.change(state => {
   const actor = this.active(state, actorId); if (state.ledger.bonusAction !== null) throw new Error('Bonus action already spent');
   if (!actor.bonusActions.includes(feature)) throw new Error('No feature grants that Bonus Action');
   state.phase = 'bonus-object'; state.ledger.bonusAction = feature;
   if (options.slotSpent) this.spendSlot(state, actorId); if (options.verbal) this.breakHidden(state, actor, 'verbal-spell');
   let result: ActionResolution | null;
   if (options.action) {
    if (!(actor.bonusActionGrants[feature] ?? []).includes(options.action.action)) throw new Error('Feature does not grant that core action as a Bonus Action');
    result = this.executeAction(state, actor, options.action);
   }
   else result = this.resolve(state, actor, 'Magic', options.payload);
   this.event(state, actorId, 'bonus-action', { feature }); return result;
  });
 }
 interactObject(actorId: string, objectId: string, payload?: unknown): ActionResolution {
  return this.change(state => {
   const actor = this.active(state, actorId); text(objectId, 'object'); if (state.ledger.freeObject !== null) throw new Error('Free object interaction already spent; use Utilize');
   state.phase = 'bonus-object'; const result = this.resolve(state, actor, 'Utilize', { objectId, payload, free: true });
   state.ledger.freeObject = objectId; this.event(state, actorId, 'free-object', { objectId }); return result;
  });
 }
 /** Per-attack weapon equip/unequip is separate from the turn's free object interaction. */
 weaponInteraction(actorId: string, operation: 'equip' | 'unequip', weaponId: string, timing: 'before' | 'after' = 'before'): void {
  this.change(state => {
   this.active(state, actorId); text(weaponId, 'weapon');
   if ((state.ledger.action !== 'Attack' && state.ledger.actionSurge !== 'Attack') || (timing === 'before' ? state.ledger.attacksRemaining <= 0 : state.ledger.attacksMade <= 0)) throw new Error('Weapon interaction requires an Attack action attack');
   const attackIndex = state.ledger.attacksMade - Number(timing === 'after');
   const prior = state.events.filter(e => e.turn === state.turn && e.actorId === actorId && e.kind === 'weapon-interaction' && (e.detail as { attack: number }).attack === attackIndex);
   if (prior.length) throw new Error('One equip or unequip interaction per attack');
   this.event(state, actorId, 'weapon-interaction', { operation, weaponId, attack: attackIndex, timing });
  });
 }
 /** External tool/check resolvers can consume the same one-use Help effect. */
 consumeHelp(actorId: string, subject: { skill?: Skill; tool?: string }): boolean {
  return this.change(state => {
   this.actor(state, actorId);
   if ((subject.skill === undefined) === (subject.tool === undefined)) throw new Error('Choose one Help skill or tool');
   const matches = (h: HelpBenefit) => h.allyId === actorId && (subject.skill !== undefined ? h.skill === subject.skill : h.tool === subject.tool);
   const available = state.help.some(matches); state.help = state.help.filter(h => !matches(h)); return available;
  });
 }
 endHidden(actorId: string, reason: 'damage' | 'loud-sound' | 'verbal-spell' | 'found'): void {
  this.change(state => { this.breakHidden(state, this.actor(state, actorId), reason); });
 }
 breakConcentration(actorId: string): void {
  this.change(state => { const actor = this.actor(state, actorId); actor.concentrating = null; if (actor.readied?.response.kind === 'spell') actor.readied = null; this.event(state, actorId, 'concentration-ended', null); });
 }
 openReactionWindow(trigger: string, eligible: readonly string[], timing: 'before' | 'after' = 'after'): string {
  return this.change(state => {
   if (!state.started) throw new Error('Combat has not started'); text(trigger, 'reaction trigger');
   if (new Set(eligible).size !== eligible.length) throw new Error('Duplicate reaction participant');
   for (const id of eligible) this.actor(state, id);
   const id = `reaction:${state.turn}:${state.events.length + 1}`;
   state.windows.push({ id, trigger, eligible: [...eligible], responded: [], timing, resumePhase: state.phase }); state.phase = 'reaction';
   this.event(state, this.activeActorId, 'reaction-window', { id, trigger, timing }); return id;
  });
 }
 openOpportunityWindow(context: OpportunityContext): string | null {
  if (!opportunityProvoked(this.current, context)) return null;
  const id = this.openReactionWindow('opportunity-attack', [context.attackerId], 'before');
  this.current.windows.at(-1)!.opportunity = { moverId: context.moverId, attackerId: context.attackerId }; return id;
 }
 react(actorId: string, windowId: string, choice: { kind: 'pass' } | { kind: 'ready'; feet?: number } | { kind: 'opportunity'; payload: unknown } | { kind: 'feature'; feature: string; payload: unknown; slotSpent?: boolean; verbal?: boolean }): ActionResolution | null {
  return this.change(state => {
   const window = state.windows.at(-1); if (!window || window.id !== windowId) throw new Error('Reaction window is not current');
   if (!window.eligible.includes(actorId) || window.responded.includes(actorId)) throw new Error('Participant is not eligible or already responded');
   const actor = this.actor(state, actorId); window.responded.push(actorId);
   if (choice.kind === 'pass') { this.event(state, actorId, 'reaction-passed', { windowId }); return null; }
   if (actor.dead || !actor.reactionAvailable || !conditionEffects(actor.conditions, actor.exhaustion).canReact) throw new Error('Reaction unavailable');
   actor.reactionAvailable = false;
   let result: ActionResolution | null = null;
   if (choice.kind === 'opportunity') {
    if (window.opportunity?.attackerId !== actorId) throw new Error('No Opportunity Attack in this window');
    result = this.resolve(state, actor, 'Attack', choice.payload, window.opportunity.moverId, true); this.breakHidden(state, actor, 'attack-roll');
   } else if (choice.kind === 'feature') {
    if (!actor.reactionFeatures.includes(choice.feature)) throw new Error('No feature grants this Reaction');
    if (choice.slotSpent) this.spendSlot(state, actorId); if (choice.verbal) this.breakHidden(state, actor, 'verbal-spell');
    const featureResult=this.adapters.reactionFeature?.({...this.context(state,actor,choice.payload),feature:choice.feature});
    if(featureResult){text(featureResult.kind,'reaction feature resolution');result=featureResult;this.event(state,actorId,result.kind,result.detail);}
    else result = this.resolve(state, actor, 'Magic', { feature: choice.feature, payload: choice.payload });
   } else {
    const ready = actor.readied; if (!ready || ready.trigger !== window.trigger) throw new Error('Ready trigger does not match');
    if (ready.response.kind === 'spell') {
     if (actor.concentrating !== `ready:${ready.response.spellId}`) throw new Error('Readied spell concentration was lost');
     result = this.adapters.releaseSpell!({ ...this.context(state, actor, undefined, undefined, true), spellId: ready.response.spellId });
     this.event(state, actorId, result.kind, result.detail);
     if (actor.concentrating === `ready:${ready.response.spellId}`) actor.concentrating = null;
    } else if (ready.response.kind === 'move') {
     const maximumFeet = movementSpeed(actor.speed, actor.conditions, actor.exhaustion);
     if (choice.feet === undefined) throw new Error('Readied movement requires a distance');
     number(choice.feet, 'readied movement', 0, maximumFeet);
     result = { kind: 'readied-movement', detail: { feet: choice.feet, maximumFeet } };
     this.event(state, actorId, result.kind, result.detail);
    } else {
     const intent = ready.response.intent;
     if (intent.action === 'Attack') { result = this.resolve(state, actor, 'Attack', ready.response.payload, ready.response.targetId, true); this.breakHidden(state, actor, 'attack-roll'); }
     else if (intent.action === 'Dash') { result = { kind: 'readied-dash', detail: { additionalMovement: movementSpeed(actor.speed, actor.conditions, actor.exhaustion) } }; this.event(state, actor.id, result.kind, result.detail); }
     else if (intent.action === 'Magic') result = this.executeAction(state, actor, intent);
     else result = this.executeAction(state, actor, intent);
    }
    actor.readied = null;
   }
   this.event(state, actorId, 'reaction', { windowId, kind: choice.kind }); return result;
  });
 }
 closeReactionWindow(windowId: string): void {
  this.change(state => {
   const window = state.windows.at(-1); if (!window || window.id !== windowId) throw new Error('Reaction window is not current');
   if (window.eligible.some(id => !window.responded.includes(id))) throw new Error('Every eligible participant must respond or pass');
   state.windows.pop(); state.phase = window.resumePhase; this.event(state, this.activeActorId, 'reaction-window-closed', { windowId });
  });
 }
 /** Resuming a suspended choice is a new externally addressable window.
  * Preserve its response ledger and original continuation phase, while making
  * stale responses/deadlines for the former identity harmless after persistence.
  */
 resumeReactionWindow(windowId: string): string {
  return this.change(state => {
   const window = state.windows.at(-1); if (!window || window.id !== windowId) throw new Error('Reaction window is not current');
   if (window.eligible.every(id => window.responded.includes(id))) throw new Error('Reaction window has no pending responses');
   const id = `reaction:${state.turn}:${state.events.length + 1}`;
   window.id = id; state.phase = 'reaction';
   this.event(state, this.activeActorId, 'reaction-window-resumed', { id, previousWindowId: windowId, trigger: window.trigger });
   return id;
  });
 }
}
