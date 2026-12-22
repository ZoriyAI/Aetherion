/** Server rules: PHB 2024 / SRD 5.2; project docs 00, 15, 16.
 * Primary rules: https://www.dndbeyond.com/sources/dnd/br-2024/spell-descriptions
 * https://www.dndbeyond.com/sources/dnd/br-2024/rules-glossary
 * https://www.dndbeyond.com/sources/dnd/br-2024/character-classes
 * https://www.dndbeyond.com/magic-items/8960641-potion-of-healing
 */
import { randomInt } from 'node:crypto';
import { ABILITIES, conditionEffects, rollD20, rollDie, resolveSavingThrow } from './index.ts';
import type { Ability, Condition, RNG } from './index.ts';

const secure: RNG = (min, max) => randomInt(min, max + 1);
function integer(value: number, min: number, max: number, name: string): number {
 if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(`${name}: ${min}..${max}`);
 return value;
}
function distance(value: number, name: string): number {
 if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name} must be finite and nonnegative`);
 return value;
}
function identity(value: string, name: string): void {
 if (typeof value !== 'string' || !value.trim()) throw new RangeError(`${name} is required`);
}

export type SpellActionCost = 'action' | 'bonusAction' | 'reaction';
export type SpellPayment = { kind: 'slot'; level: number; pool: 'standard' | 'pact' } | { kind: 'slotless' };
export type SpellCastIntent = {
 castId: string; turnId: string; spellId: string; spellLevel: number;
 cost: SpellActionCost; payment: SpellPayment;
 /** Restricted additional actions must never be folded into ordinary actionsRemaining. */
 actionSource?: 'normal' | 'actionSurge';
 /** Actual required components after features such as Subtle Spell. */
 components: readonly ('V' | 'S' | 'M')[];
};
export type SpellTurnState = {
 /** actionsRemaining counts only actions that permit Magic (never Action Surge). */
 actorId: string; actionsRemaining: number; bonusActionAvailable: boolean; reactionAvailable: boolean;
 standardSlots: readonly number[]; pactSlots: { level: number; remaining: number };
 /** Global current turn identity, including another creature's turn for reactions. */
 slotSpentOnTurn: string | null; conditions: readonly Condition[]; exhaustion: number; raging: boolean;
 pendingCast: SpellCastIntent | null;
 /** Suspended casts when a legal Reaction interrupts the caster's own spell. */
 suspendedCasts?: readonly SpellCastIntent[];
};

function validateSpellState(state: SpellTurnState): void {
 identity(state.actorId, 'actorId'); integer(state.actionsRemaining, 0, Number.MAX_SAFE_INTEGER, 'actions');
 if (state.standardSlots.length !== 9) throw new RangeError('standardSlots must have nine levels');
 for (const slots of state.standardSlots) integer(slots, 0, Number.MAX_SAFE_INTEGER, 'slot count');
 integer(state.pactSlots.level, 0, 9, 'pact level'); integer(state.pactSlots.remaining, 0, Number.MAX_SAFE_INTEGER, 'pact slots');
 if (!state.pactSlots.level && state.pactSlots.remaining) throw new RangeError('Pact slots require a spell level');
 conditionEffects(state.conditions, state.exhaustion);
}
function validateIntent(intent: SpellCastIntent): void {
 identity(intent.castId, 'castId'); identity(intent.turnId, 'turnId'); identity(intent.spellId, 'spellId');
 integer(intent.spellLevel, 0, 9, 'spell level');
 if (!['action', 'bonusAction', 'reaction'].includes(intent.cost)) throw new RangeError('Invalid casting action');
 if (intent.actionSource !== undefined && intent.actionSource !== 'normal' && intent.actionSource !== 'actionSurge') throw new RangeError('Invalid casting action source');
 if (intent.actionSource === 'actionSurge') throw new RangeError('Action Surge cannot take the Magic action');
 if (intent.components.some(c => !['V', 'S', 'M'].includes(c))) throw new RangeError('Invalid spell component');
 if (intent.payment.kind === 'slot') {
  integer(intent.payment.level, 1, 9, 'slot level');
  if (!intent.spellLevel || intent.payment.level < intent.spellLevel) throw new RangeError('Slot cannot cast this spell');
  if (!['standard', 'pact'].includes(intent.payment.pool)) throw new RangeError('Invalid slot pool');
 } else if (intent.payment.kind !== 'slotless') throw new RangeError('Invalid spell payment');
}
function availableSlot(state: SpellTurnState, payment: Extract<SpellPayment, { kind: 'slot' }>): number {
 return payment.pool === 'standard' ? state.standardSlots[payment.level - 1] : state.pactSlots.level === payment.level ? state.pactSlots.remaining : 0;
}
function spendAction(state: SpellTurnState, cost: SpellActionCost): SpellTurnState {
 if (!conditionEffects(state.conditions, state.exhaustion).canAct) throw new RangeError('Actor cannot act');
 const next = structuredClone(state);
 if (cost === 'action') {
  if (!next.actionsRemaining) throw new RangeError('No action available');
  next.actionsRemaining--;
 } else if (cost === 'bonusAction') {
  if (!next.bonusActionAvailable) throw new RangeError('No Bonus Action available');
  next.bonusActionAvailable = false;
 } else {
  if (!next.reactionAvailable) throw new RangeError('No Reaction available');
  next.reactionAvailable = false;
 }
 return next;
}

/** Consume the action now; reserve a slot until the Counterspell window closes.
 * The caller must persist this state atomically with its combat/version lock.
 */
export function beginSpellCast(state: SpellTurnState, intent: SpellCastIntent): SpellTurnState {
 validateSpellState(state); validateIntent(intent);
 if (state.pendingCast && state.pendingCast.turnId !== intent.turnId) throw new RangeError('Pending spell window belongs to another turn');
 if (state.pendingCast && intent.cost !== 'reaction') throw new RangeError('A spell is already being cast');
 if ([state.pendingCast, ...state.suspendedCasts ?? []].some(cast => cast?.castId === intent.castId)) throw new RangeError('Cast identity is already pending');
 if (state.raging) throw new RangeError('Cannot cast spells while raging');
 if (intent.payment.kind === 'slot') {
  const slotReserved = [state.pendingCast, ...state.suspendedCasts ?? []].some(cast => cast?.turnId === intent.turnId && cast.payment.kind === 'slot');
  if (state.slotSpentOnTurn === intent.turnId || slotReserved) throw new RangeError('Only one spell slot can be expended per turn');
  if (availableSlot(state, intent.payment) < 1) throw new RangeError('No requested spell slot available');
 }
 const next = spendAction(state, intent.cost);
 if (next.pendingCast) next.suspendedCasts = [...next.suspendedCasts ?? [], next.pendingCast];
 next.pendingCast = structuredClone(intent);
 return next;
}

/** Idempotency belongs to the transaction/turn layer; a closed window is rejected. */
export type SpellCastResolution = { state: SpellTurnState; cast: SpellCastIntent; effectApplies: boolean; slotExpended: boolean };
export function completeSpellCast(state: SpellTurnState, castId: string, outcome: 'resolved' | 'countered'): SpellCastResolution {
 validateSpellState(state);
 if (!state.pendingCast || state.pendingCast.castId !== castId) throw new RangeError('No matching open spell window');
 if (outcome !== 'resolved' && outcome !== 'countered') throw new RangeError('Invalid spell outcome');
 const cast = state.pendingCast;
 validateIntent(cast);
 const next = structuredClone(state);
 let slotExpended = false;
 if (outcome === 'resolved' && cast.payment.kind === 'slot') {
  if (state.slotSpentOnTurn === cast.turnId || availableSlot(state, cast.payment) < 1) throw new RangeError('Reserved spell slot unavailable');
  const level = cast.payment.level;
  if (cast.payment.pool === 'standard') next.standardSlots = next.standardSlots.map((n, i) => i === level - 1 ? n - 1 : n);
  else next.pactSlots.remaining--;
  next.slotSpentOnTurn = cast.turnId;
  slotExpended = true;
 }
 const suspended = [...next.suspendedCasts ?? []];
 next.pendingCast = suspended.pop() ?? null;
 if (next.suspendedCasts) next.suspendedCasts = suspended;
 return { state: next, cast: structuredClone(cast), effectApplies: outcome === 'resolved', slotExpended };
}

export type CounterspellWindow = {
 target: SpellTurnState; counterspeller: SpellTurnState; saveDC: number;
 targetConSaveBonus: number; saveAdvantage: boolean; saveDisadvantage: boolean;
};
export function openCounterspellWindow(input: {
 target: SpellTurnState; counterspeller: SpellTurnState; castId: string; turnId: string;
 payment: SpellPayment; distanceFeet: number; canSeeCaster: boolean;
 saveDC: number; targetConSaveBonus: number; saveAdvantage?: boolean; saveDisadvantage?: boolean;
}): CounterspellWindow {
 validateSpellState(input.target); validateSpellState(input.counterspeller);
 const targetCast = input.target.pendingCast;
 if (!targetCast) throw new RangeError('Target is not casting a spell');
 if (input.turnId !== targetCast.turnId) throw new RangeError('Spell window belongs to another turn');
 if (input.target.actorId === input.counterspeller.actorId) throw new RangeError('Counterspell window requires distinct participants');
 if (!input.canSeeCaster || distance(input.distanceFeet, 'Counterspell distance') > 60 || !targetCast.components.length) throw new RangeError('Counterspell trigger is not satisfied');
 integer(input.saveDC, 0, Number.MAX_SAFE_INTEGER, 'spell save DC');
 integer(input.targetConSaveBonus, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'Constitution save bonus');
 const counterspeller = beginSpellCast(input.counterspeller, {
  castId: input.castId, turnId: input.turnId, spellId: 'counterspell', spellLevel: 3,
  cost: 'reaction', payment: input.payment, components: ['S'],
 });
 return { target: structuredClone(input.target), counterspeller, saveDC: input.saveDC,
  targetConSaveBonus: input.targetConSaveBonus, saveAdvantage: input.saveAdvantage ?? false, saveDisadvantage: input.saveDisadvantage ?? false };
}
/** Resolve only after the counterspeller's own reaction window has closed.
 * A reaction chain uses begin/completeSpellCast at each nesting level.
 */
export function resolveCounterspellWindow(window: CounterspellWindow, rng: RNG = secure, priorCounterspellResolution?: SpellCastResolution) {
 const counter = window.counterspeller.pendingCast;
 if (!counter || counter.spellId !== 'counterspell') throw new RangeError('Counterspell is not pending');
 const targetCast = window.target.pendingCast;
 if (!targetCast) throw new RangeError('Target spell window is closed');
 if (priorCounterspellResolution) {
  if (priorCounterspellResolution.cast.castId !== counter.castId || priorCounterspellResolution.state.actorId !== window.counterspeller.actorId
   || priorCounterspellResolution.cast.spellId !== 'counterspell') throw new RangeError('Counterspell resolution belongs to another window');
  if (!priorCounterspellResolution.effectApplies) {
   return { target: completeSpellCast(window.target, targetCast.castId, 'resolved'), counterspeller: priorCounterspellResolution, save: null, countered: false };
  }
 }
 const face = rollD20(rng, window.saveAdvantage, window.saveDisadvantage);
 const save = resolveSavingThrow(face, window.targetConSaveBonus, window.saveDC, 'con', window.target.conditions);
 const counterspeller = priorCounterspellResolution ?? completeSpellCast(window.counterspeller, counter.castId, 'resolved');
 const target = completeSpellCast(window.target, targetCast.castId, save.success ? 'resolved' : 'countered');
 return { target, counterspeller, save, countered: !save.success };
}

export type HealingSpell = 'cure-wounds' | 'healing-word';
export function rollHealingSpell(spell: HealingSpell, slotLevel: number, spellcastingModifier: number, rng: RNG = secure) {
 if (spell !== 'cure-wounds' && spell !== 'healing-word') throw new RangeError('Unknown healing spell');
 integer(slotLevel, 1, 9, 'casting level'); integer(spellcastingModifier, -Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 'spellcasting modifier');
 const sides = spell === 'cure-wounds' ? 8 : 4;
 const rolls = Array.from({ length: slotLevel * 2 }, () => rollDie(rng, sides));
 return { spell, rolls, amount: Math.max(0, rolls.reduce((sum, n) => sum + n, 0) + spellcastingModifier),
  cost: spell === 'cure-wounds' ? 'action' as const : 'bonusAction' as const,
  notation: `${slotLevel * 2}d${sides}${spellcastingModifier < 0 ? '' : '+'}${spellcastingModifier}` };
}

export function applyHealing(hitPoints: { hp: number; maxHp: number; dead: boolean }, amount: number) {
 integer(hitPoints.maxHp, 1, Number.MAX_SAFE_INTEGER, 'maximum HP'); integer(hitPoints.hp, 0, hitPoints.maxHp, 'HP');
 integer(amount, 0, Number.MAX_SAFE_INTEGER, 'healing');
 const restored = hitPoints.dead ? 0 : Math.min(amount, hitPoints.maxHp - hitPoints.hp);
 return { ...hitPoints, hp: hitPoints.hp + restored, restored, regainedConsciousness: hitPoints.hp === 0 && restored > 0, resetDeathSaves: restored > 0 };
}

export type HealingPotionStock = { remaining: number; usedThisCombat: number; beltCap: number | null };
export function useHealingPotion(input: {
 actor: SpellTurnState; stock: HealingPotionStock; distanceFeet: number; inCombat: boolean;
 target: { hp: number; maxHp: number; dead: boolean };
}, rng: RNG = secure) {
 validateSpellState(input.actor);
 if (input.actor.pendingCast) throw new RangeError('Resolve the pending spell before using a potion');
 integer(input.stock.remaining, 0, Number.MAX_SAFE_INTEGER, 'potions'); integer(input.stock.usedThisCombat, 0, Number.MAX_SAFE_INTEGER, 'potions used');
 if (input.stock.beltCap !== null) integer(input.stock.beltCap, 0, Number.MAX_SAFE_INTEGER, 'belt capacity');
 if (!input.stock.remaining || (input.inCombat && input.stock.beltCap !== null && input.stock.usedThisCombat >= input.stock.beltCap)) throw new RangeError('No accessible healing potion');
 if (distance(input.distanceFeet, 'potion recipient distance') > 5) throw new RangeError('Potion recipient is out of reach');
 applyHealing(input.target, 0);
 const actor = spendAction(input.actor, 'bonusAction');
 const rolls = [rollDie(rng, 4), rollDie(rng, 4)];
 const amount = rolls[0] + rolls[1] + 2;
 return { actor, stock: { ...input.stock, remaining: input.stock.remaining - 1, usedThisCombat: input.stock.usedThisCombat + (input.inCombat ? 1 : 0) },
  rolls, amount, healing: applyHealing(input.target, amount) };
}

export function resolveSaveDamage(input: {
 damage: number; ability: Ability; success: boolean; onSuccess: 'half' | 'none';
 evasion: boolean; conditions: readonly Condition[];
}) {
 integer(input.damage, 0, Number.MAX_SAFE_INTEGER, 'damage');
 if (!ABILITIES.includes(input.ability) || !['half', 'none'].includes(input.onSuccess)) throw new RangeError('Invalid saving throw damage rule');
 const evasionApplies = input.evasion && input.ability === 'dex' && input.onSuccess === 'half' && !conditionEffects(input.conditions).incapacitated;
 const damage = evasionApplies ? input.success ? 0 : Math.floor(input.damage / 2) : input.success ? input.onSuccess === 'half' ? Math.floor(input.damage / 2) : 0 : input.damage;
 return { damage, evasionApplies };
}

export type Point3 = { x: number; y: number; z: number };
export type Bounds3 = { min: Point3; max: Point3 };
type DirectedArea = { origin: Point3; direction: Point3 };
export type SpellArea =
 | (DirectedArea & { shape: 'Cone'; length: number; includeOrigin: boolean })
 | (DirectedArea & { shape: 'Cube'; up: Point3; size: number; originFaceOffset: { right: number; up: number }; includeOrigin: boolean })
 | (DirectedArea & { shape: 'Cylinder'; radius: number; height: number })
 | { shape: 'Emanation'; originBounds: Bounds3; radius: number; includeOrigin: boolean }
 | (DirectedArea & { shape: 'Line'; up: Point3; length: number; width: number; height: number; includeOrigin: boolean })
 | { shape: 'Sphere'; origin: Point3; radius: number };

function point(value: Point3): void {
 if (![value.x, value.y, value.z].every(Number.isFinite)) throw new RangeError('Area coordinates must be finite');
}
const subtract = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Point3, b: Point3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Point3, b: Point3): Point3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
function unit(vector: Point3): Point3 {
 point(vector); const norm = Math.hypot(vector.x, vector.y, vector.z);
 if (!norm || !Number.isFinite(norm)) throw new RangeError('Area direction must be nonzero');
 return { x: vector.x / norm, y: vector.y / norm, z: vector.z / norm };
}
function positive(value: number, name: string): number {
 distance(value, name); if (!value) throw new RangeError(`${name} must be positive`); return value;
}
function bounds(value: Bounds3): void {
 point(value.min); point(value.max);
 if (value.min.x > value.max.x || value.min.y > value.max.y || value.min.z > value.max.z) throw new RangeError('Inverted origin bounds');
}
function insideBounds(value: Bounds3, p: Point3): boolean {
 return p.x >= value.min.x && p.x <= value.max.x && p.y >= value.min.y && p.y <= value.max.y && p.z >= value.min.z && p.z <= value.max.z;
}
function nearestToBounds(value: Bounds3, p: Point3): Point3 {
 return { x: Math.max(value.min.x, Math.min(value.max.x, p.x)), y: Math.max(value.min.y, Math.min(value.max.y, p.y)), z: Math.max(value.min.z, Math.min(value.max.z, p.z)) };
}

/** Continuous point geometry in feet, independent of optional grid/token occupancy.
 * Cube origin can be anywhere on its chosen face; Cylinder direction points from
 * either its top or bottom origin into its volume. Line height is explicit input:
 * the rules provide length/width, so a 3D scene must supply its adjudicated height.
 * Test every affected point's unobstructed path using the world-geometry adapter.
 */
export function areaContainsPoint(area: SpellArea, target: Point3): boolean {
 point(target);
 if (area.shape === 'Emanation') {
  bounds(area.originBounds); positive(area.radius, 'emanation radius');
  if (insideBounds(area.originBounds, target)) return area.includeOrigin;
  const delta = subtract(target, nearestToBounds(area.originBounds, target));
  return dot(delta, delta) <= area.radius ** 2;
 }
 point(area.origin);
 const delta = subtract(target, area.origin), radiusSquared = dot(delta, delta);
 if (area.shape === 'Sphere') return radiusSquared <= positive(area.radius, 'sphere radius') ** 2;
 const forward = unit(area.direction), along = dot(delta, forward);
 if (area.shape === 'Cone') {
  positive(area.length, 'cone length');
  if (radiusSquared === 0) return area.includeOrigin;
  return along >= 0 && along <= area.length && Math.max(0, radiusSquared - along ** 2) <= (along / 2) ** 2;
 }
 if (area.shape === 'Cylinder') {
  positive(area.height, 'cylinder height'); positive(area.radius, 'cylinder radius');
  return along >= 0 && along <= area.height && Math.max(0, radiusSquared - along ** 2) <= area.radius ** 2;
 }
 if (area.shape !== 'Cube' && area.shape !== 'Line') throw new RangeError('Unknown area shape');
 const right = unit(cross(unit(area.up), forward)), up = cross(forward, right);
 const horizontal = dot(delta, right), vertical = dot(delta, up);
 if (area.shape === 'Cube') {
  positive(area.size, 'cube size');
  distance(area.originFaceOffset.right, 'cube origin right offset'); distance(area.originFaceOffset.up, 'cube origin up offset');
  if (area.originFaceOffset.right > area.size || area.originFaceOffset.up > area.size) throw new RangeError('Cube origin must be on its face');
  if (radiusSquared === 0) return area.includeOrigin;
  return along >= 0 && along <= area.size && horizontal >= -area.originFaceOffset.right && horizontal <= area.size - area.originFaceOffset.right
   && vertical >= -area.originFaceOffset.up && vertical <= area.size - area.originFaceOffset.up;
 }
 positive(area.length, 'line length'); positive(area.width, 'line width'); positive(area.height, 'line height');
 if (radiusSquared === 0) return area.includeOrigin;
 return along >= 0 && along <= area.length && Math.abs(horizontal) <= area.width / 2 && Math.abs(vertical) <= area.height / 2;
}

/** The world adapter must test Total Cover along the path from the area origin. */
export function areaAffectsPoint(area: SpellArea, target: Point3, hasUnblockedPath: (origin: Point3, target: Point3) => boolean): boolean {
 if (!areaContainsPoint(area, target)) return false;
 const origin = area.shape === 'Emanation' ? nearestToBounds(area.originBounds, target) : area.origin;
 return hasUnblockedPath(origin, target);
}

/** Re-evaluate an aura at the source's current occupied bounds after movement. */
export function moveEmanation(area: Extract<SpellArea, { shape: 'Emanation' }>, originBounds: Bounds3): Extract<SpellArea, { shape: 'Emanation' }> {
 bounds(originBounds); positive(area.radius, 'emanation radius');
 return { ...structuredClone(area), originBounds: structuredClone(originBounds) };
}
