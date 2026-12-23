import { checkEncumbrance2024 as canonicalEncumbrance, getTravelPaceRules2024 as canonicalPace } from '../../engine/world_economy_and_allies_v11.ts';
import type { TravelPace } from '../../engine/world_economy_and_allies_v11.ts';
import { conditionEffects, exhaustionPenalty, movementSpeed } from './index.ts';

/** docs/18 §5. Pure domain operations; callers persist admitted transitions.
 * The document does not define starvation timing, lifestyle attitude mappings,
 * facility prerequisites/prices or the Bastion event table. Those need explicit
 * authoritative adjudication; this module never supplies invented outcomes.
 */
const quantity = (value: number, name: string): number => {
 if (!Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) throw new RangeError(`${name} must be a finite nonnegative quantity`);
 return value;
};
const integer = (value: number, min: number, max: number, name: string): number => {
 if (!Number.isSafeInteger(value) || value < min || value > max) throw new RangeError(`${name} must be an integer in ${min}..${max}`);
 return value;
};
const identity = (value: string, name: string): string => {
 if (typeof value !== 'string' || !value.trim()) throw new RangeError(`${name} is required`);
 return value;
};

export const LIFESTYLE_DAILY_CP = { Wretched: 0, Squalid: 10, Poor: 20, Modest: 100, Comfortable: 200, Wealthy: 400, Aristocratic: 1000 } as const;
export type Lifestyle = keyof typeof LIFESTYLE_DAILY_CP;
export function lifestyleExpense2024(lifestyle: Lifestyle, days: number, aristocraticDailyCp?: number) {
 if (!Object.hasOwn(LIFESTYLE_DAILY_CP, lifestyle)) throw new RangeError('Unknown lifestyle');
 integer(days, 0, Number.MAX_SAFE_INTEGER, 'days');
 const dailyCp = lifestyle === 'Aristocratic'
  ? integer(aristocraticDailyCp as number, 1000, Number.MAX_SAFE_INTEGER, 'aristocratic daily CP')
  : LIFESTYLE_DAILY_CP[lifestyle];
 if (lifestyle !== 'Aristocratic' && aristocraticDailyCp !== undefined) throw new RangeError('Custom rate is only allowed for Aristocratic lifestyle');
 const totalCp = integer(dailyCp * days, 0, Number.MAX_SAFE_INTEGER, 'total CP');
 return { lifestyle, days, dailyCp, totalCp, totalGp: totalCp / 100 };
}

export function travelPace2024(pace: TravelPace) {
 if (!['Fast', 'Normal', 'Slow'].includes(pace)) throw new RangeError('Unknown travel pace');
 return canonicalPace(pace);
}

export function encumbrance2024(strength: number, gearWeightLb: number, totalCoins: number) {
 integer(strength, 1, 30, 'strength'); quantity(gearWeightLb, 'gear weight');
 integer(totalCoins, 0, Number.MAX_SAFE_INTEGER, 'coin count');
 const result = canonicalEncumbrance(strength, gearWeightLb, totalCoins);
 quantity(result.totalWeightLb, 'total weight');
 // docs/18 permits blocking pickup or a speed penalty; choose the explicit
 // pickup-admission boundary without inventing a number of feet to subtract.
 return { ...result, pickupAllowed: !result.encumbered };
}

export function exhaustion2024(level: number, baseSpeedFeet: number) {
 const effects = conditionEffects([], level);
 return { level, d20Modifier: -exhaustionPenalty(level), speedPenaltyFeet: effects.speedPenaltyFeet, speedFeet: movementSpeed(baseSpeedFeet, [], level), dead: effects.dead };
}
export function gainExhaustion2024(level: number, gainedLevels: number, baseSpeedFeet: number) {
 integer(level, 0, 6, 'exhaustion'); integer(gainedLevels, 0, Number.MAX_SAFE_INTEGER, 'gained exhaustion');
 return exhaustion2024(Math.min(6, level + gainedLevels), baseSpeedFeet);
}

export interface SupplyDayInput {
 foodLb: number;
 waterGallons: number;
 creatures: number;
 days: number;
}
/** 1 lb food + 1 gallon water per creature per day per docs/18.
 * Reports deficits, not automatic exhaustion: the source omits grace periods,
 * partial-ration saves, climate/size modifiers and recovery prerequisites.
 */
export function consumeSupplies2024(input: SupplyDayInput) {
 quantity(input.foodLb, 'food'); quantity(input.waterGallons, 'water');
 integer(input.creatures, 1, Number.MAX_SAFE_INTEGER, 'creatures'); integer(input.days, 0, Number.MAX_SAFE_INTEGER, 'days');
 const required = integer(input.creatures * input.days, 0, Number.MAX_SAFE_INTEGER, 'supply requirement');
 const foodConsumedLb = Math.min(required, input.foodLb), waterConsumedGallons = Math.min(required, input.waterGallons);
 return { foodRequiredLb: required, waterRequiredGallons: required, foodConsumedLb, waterConsumedGallons,
  foodRemainingLb: input.foodLb - foodConsumedLb, waterRemainingGallons: input.waterGallons - waterConsumedGallons,
  foodShortfallLb: required - foodConsumedLb, waterShortfallGallons: required - waterConsumedGallons,
  exhaustionAdjudicationRequired: foodConsumedLb < required || waterConsumedGallons < required };
}

export const BASTION_ORDERS = ['Craft', 'Empower', 'Harvest', 'Maintain', 'Recruit', 'Research', 'Trade'] as const;
export type BastionOrder = typeof BASTION_ORDERS[number];
export interface BastionFacility { id: string; name: string; allowedOrders: readonly BastionOrder[] }
export interface BastionState { id: string; foundedDay: number; lastTurnDay: number; facilities: readonly BastionFacility[] }
function validateFacilities(facilities: readonly BastionFacility[]) {
 const ids = new Set<string>();
 for (const facility of facilities) {
  identity(facility.id, 'facility ID'); identity(facility.name, 'facility name');
  if (ids.has(facility.id)) throw new RangeError('Duplicate facility ID');
  ids.add(facility.id);
  if (new Set(facility.allowedOrders).size !== facility.allowedOrders.length || facility.allowedOrders.some(order => !BASTION_ORDERS.includes(order))) throw new RangeError('Invalid facility orders');
 }
}
export function foundBastion2024(id: string, characterLevel: number, currentDay: number, facilities: readonly BastionFacility[]): BastionState {
 identity(id, 'Bastion ID'); integer(characterLevel, 1, 20, 'character level'); integer(currentDay, 0, Number.MAX_SAFE_INTEGER, 'day');
 if (characterLevel < 5) throw new RangeError('Bastion requires character level 5');
 validateFacilities(facilities);
 return { id, foundedDay: currentDay, lastTurnDay: currentDay, facilities: facilities.map(f => ({ ...f, allowedOrders: [...f.allowedOrders] })) };
}
export interface BastionOrderRequest { facilityId: string; order: BastionOrder; costCp: number }
/** Event identity, legal facility orders and costs come from validated campaign
 * content. This advances the seven-day clock and debits orders atomically; it
 * does not fabricate facility rewards, prerequisites or event-table results.
 */
export function bastionTurn2024(state: BastionState, input: { currentDay: number; availableCp: number; orders: readonly BastionOrderRequest[]; eventId: string }) {
 identity(state.id, 'Bastion ID'); identity(input.eventId, 'Bastion event');
 integer(state.foundedDay, 0, Number.MAX_SAFE_INTEGER, 'founding day'); integer(state.lastTurnDay, state.foundedDay, Number.MAX_SAFE_INTEGER, 'last turn day');
 integer(input.currentDay, state.lastTurnDay, Number.MAX_SAFE_INTEGER, 'day'); integer(input.availableCp, 0, Number.MAX_SAFE_INTEGER, 'available CP');
 validateFacilities(state.facilities);
 if (input.currentDay - state.lastTurnDay < 7) throw new RangeError('Bastion turn requires 7 elapsed days');
 const used = new Set<string>(); let totalCostCp = 0;
 for (const request of input.orders) {
  const facility = state.facilities.find(f => f.id === request.facilityId);
  if (!facility || !facility.allowedOrders.includes(request.order)) throw new RangeError('Order is not available at this facility');
  if (used.has(facility.id)) throw new RangeError('Only one order per facility per turn');
  used.add(facility.id); integer(request.costCp, 0, Number.MAX_SAFE_INTEGER, 'order cost CP');
  totalCostCp = integer(totalCostCp + request.costCp, 0, Number.MAX_SAFE_INTEGER, 'total order cost CP');
 }
 if (totalCostCp > input.availableCp) throw new RangeError('Insufficient funds for Bastion orders');
 return { state: { ...state, lastTurnDay: input.currentDay }, totalCostCp, remainingCp: input.availableCp - totalCostCp,
  orders: input.orders.map(order => ({ ...order })), eventId: input.eventId };
}

export {rollBastionEvent2024} from './bastion.ts';
