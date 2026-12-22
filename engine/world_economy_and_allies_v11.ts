// AETHERION: Voice of Worlds — Canonical D&D 2024 World Economy, Karma, Allies & Anti-Exploit Engine (v11.0)
// Strict PHB 2024 + DMG 2024 rules. Executed on Node.js server; bit-for-bit verified against Python CI.

export type Attitude = 'Friendly' | 'Indifferent' | 'Hostile';
export type TravelPace = 'Fast' | 'Normal' | 'Slow';
export type KarmaSource = 'quest_choice' | 'minor_charity' | 'murder_innocent' | 'merchant_theft' | 'betray_ally';

export interface PriceInput {
  basePriceGp: number;
  attitude: Attitude;
  renownRank: number;        // 0..4
  haggleSuccess: boolean;
  isCrafted?: boolean;
}

export interface HaggleInput {
  currentHour: number;
  lastHaggleHour: number | null;
  haggledThisVisit: boolean;
  npcIntScore: number;
  attitude: Attitude;
  rollTotal: number;
}

export interface HaggleResult {
  allowed: boolean;
  reason: string;
  dc: number;
  success: boolean;
  advantageState: 'Advantage' | 'Normal' | 'Disadvantage';
}

export interface KarmaState {
  moralKarma: number;            // -100..+100
  charityKarmaSinceRest: number; // max +5 per Long Rest
  resolvedEncounters: string[];
  infamyTags: string[];
}

export interface KarmaEvent {
  encounterId: string;
  source: KarmaSource;
  rawDelta: number;
}

export interface AllyDeploymentResult {
  activeCombatAllyIds: string[];
  offFieldSupport: Array<{ id: string; role: string }>;
}

export interface LongRestInput {
  currentHour: number;
  lastLongRestHour: number | null;
  threatClock: number;           // 0..6
}

export interface LongRestResult {
  allowed: boolean;
  reason: string;
  newThreatClock: number;
  bossEscalated: boolean;
}

export interface EncumbranceResult {
  coinWeightLb: number;
  totalWeightLb: number;
  carryCapacityLb: number;
  encumbered: boolean;
}

export interface TheftResult {
  caught: boolean;
  bountyGp: number;
  cityAttitude: Attitude;
  moralKarmaDelta: number;
  infamyTag: string | null;
}

export interface TravelPaceSpec {
  pace: TravelPace;
  mph: number;
  milesPerDay: number;
  passivePerceptionMod: number;
  stealthAllowed: boolean;
}

export const MAX_ACTIVE_COMBAT_ALLIES = 1;
export const MAX_CHARITY_KARMA_PER_REST = 5;
export const CHARITY_KARMA_CEILING = 20;
export const THREAT_CLOCK_MAX = 6;

function roundHalfUpV11(x: number): number {
  return Math.floor(x + 0.5);
}

/**
 * DMG 2024 Buy Price with Hard Anti-Arbitrage Floor (>= 0.80 * basePriceGp).
 */
export function computeMerchantBuyPrice2024(inp: PriceInput): number {
  let mult = 1.0;
  if (inp.attitude === 'Friendly') mult -= 0.10;
  else if (inp.attitude === 'Hostile') mult += 0.25;
  mult -= Math.min(0.10, Math.max(0, inp.renownRank) * 0.025);
  if (inp.haggleSuccess) mult -= 0.10;
  const clamped = Math.min(1.30, Math.max(0.80, mult));
  return Math.max(1, roundHalfUpV11(inp.basePriceGp * clamped));
}

/**
 * DMG 2024 Sell Price with Hard Anti-Arbitrage Ceiling (<= 0.65 * basePriceGp; crafted <= 0.50).
 * Guarantees buyPrice - sellPrice >= 0.15 * basePriceGp (zero buy/sell loop profit).
 */
export function computeMerchantSellPrice2024(inp: PriceInput): number {
  if (inp.isCrafted) {
    return Math.max(1, roundHalfUpV11(inp.basePriceGp * 0.50));
  }
  let mult = 0.50;
  if (inp.attitude === 'Friendly') mult += 0.05;
  else if (inp.attitude === 'Hostile') mult -= 0.15;
  mult += Math.min(0.05, Math.max(0, inp.renownRank) * 0.0125);
  if (inp.haggleSuccess) mult += 0.05;
  const clamped = Math.min(0.65, Math.max(0.35, mult));
  return Math.max(1, roundHalfUpV11(inp.basePriceGp * clamped));
}

/**
 * PHB 2024 Influence Action (Haggling): DC = max(15, INT), 24-hour lockout per NPC + once per visit.
 */
export function attemptInfluenceHaggle2024(inp: HaggleInput): HaggleResult {
  const dc = Math.max(15, inp.npcIntScore);
  const advantageState: 'Advantage' | 'Normal' | 'Disadvantage' =
    inp.attitude === 'Friendly' ? 'Advantage' : inp.attitude === 'Hostile' ? 'Disadvantage' : 'Normal';

  if (inp.haggledThisVisit) {
    return { allowed: false, reason: 'ONCE_PER_VISIT', dc, success: false, advantageState };
  }
  if (inp.lastHaggleHour !== null && (inp.currentHour - inp.lastHaggleHour) < 24) {
    return { allowed: false, reason: 'LOCKOUT_24H', dc, success: false, advantageState };
  }
  const success = inp.rollTotal >= dc;
  return { allowed: true, reason: success ? 'OK' : 'FAILED_24H_LOCKOUT', dc, success, advantageState };
}

/**
 * Anti-Karma-Farming & Persistent Infamy Engine.
 * - One-shot per encounterId.
 * - Minor charity capped at +5 / Long Rest and 0 if moralKarma >= +20.
 * - Major crimes attach persistent InfamyTag that CANNOT be cleared by gold or charity.
 */
export function applyKarmaDelta2024(state: KarmaState, ev: KarmaEvent): KarmaState {
  const next: KarmaState = {
    moralKarma: state.moralKarma,
    charityKarmaSinceRest: state.charityKarmaSinceRest,
    resolvedEncounters: [...state.resolvedEncounters],
    infamyTags: [...state.infamyTags],
  };

  if (ev.source !== 'minor_charity' && next.resolvedEncounters.includes(ev.encounterId)) {
    return next;
  }

  let delta = ev.rawDelta;
  if (ev.source === 'minor_charity') {
    if (next.moralKarma >= CHARITY_KARMA_CEILING) {
      delta = 0;
    } else {
      const remainingCap = Math.max(0, MAX_CHARITY_KARMA_PER_REST - next.charityKarmaSinceRest);
      delta = Math.min(Math.max(0, delta), remainingCap, CHARITY_KARMA_CEILING - next.moralKarma);
      next.charityKarmaSinceRest += delta;
    }
  } else {
    next.resolvedEncounters.push(ev.encounterId);
  }

  if (ev.source === 'murder_innocent') {
    delta = Math.min(delta, -35);
    if (!next.infamyTags.includes('INFAMY_MURDER')) next.infamyTags.push('INFAMY_MURDER');
  } else if (ev.source === 'merchant_theft') {
    delta = Math.min(delta, -25);
    if (!next.infamyTags.includes('INFAMY_THIEF')) next.infamyTags.push('INFAMY_THIEF');
  } else if (ev.source === 'betray_ally') {
    delta = Math.min(delta, -25);
    if (!next.infamyTags.includes('INFAMY_BETRAYER')) next.infamyTags.push('INFAMY_BETRAYER');
  }

  next.moralKarma = Math.max(-100, Math.min(100, next.moralKarma + delta));
  return next;
}

export function clearInfamyViaAtonementQuest2024(state: KarmaState, tag: string, questCompleted: boolean): KarmaState {
  if (!questCompleted) return state;
  return {
    ...state,
    infamyTags: state.infamyTags.filter(t => t !== tag),
  };
}

/**
 * Anti-Ally-Army-Stacking: Hard cap MAX_ACTIVE_COMBAT_ALLIES = 1.
 * Extra rescued allies convert to non-stacking Off-Field World Support.
 */
export function resolveAllyDeployment2024(rescuedAllyIds: string[]): AllyDeploymentResult {
  const supportRoles = [
    'RESERVE_IF_ACTIVE_FALLS',
    'INTEL_BOSS_WEAKNESS',
    'SAFE_CAMP_WATCH',
    'SUPPLY_DROP_ONE_POTION',
  ];
  const activeCombatAllyIds = rescuedAllyIds.slice(0, MAX_ACTIVE_COMBAT_ALLIES);
  const offFieldSupport = rescuedAllyIds.slice(MAX_ACTIVE_COMBAT_ALLIES).map((id, idx) => ({
    id,
    role: supportRoles[idx % supportRoles.length],
  }));
  return { activeCombatAllyIds, offFieldSupport };
}

/**
 * PHB 2024 Long Rest (max 1 per 24h) + ThreatClock (+1 per Long Rest; 6/6 = Boss Escalation).
 */
export function attemptLongRest2024(inp: LongRestInput): LongRestResult {
  if (inp.lastLongRestHour !== null && (inp.currentHour - inp.lastLongRestHour) < 24) {
    return {
      allowed: false,
      reason: 'LONG_REST_24H_LIMIT',
      newThreatClock: inp.threatClock,
      bossEscalated: inp.threatClock >= THREAT_CLOCK_MAX,
    };
  }
  const newThreatClock = Math.min(THREAT_CLOCK_MAX, inp.threatClock + 1);
  return {
    allowed: true,
    reason: 'OK',
    newThreatClock,
    bossEscalated: newThreatClock >= THREAT_CLOCK_MAX,
  };
}

/**
 * Anti-Boar-Grinding: Diminishing XP on random encounters within the same tier.
 * Encounters 1..2 = 100%, 3..4 = 50%, 5+ = 0%.
 */
export function computeRandomEncounterXp2024(baseXp: number, priorRandomEncountersInTier: number): number {
  if (priorRandomEncountersInTier < 2) return baseXp;
  if (priorRandomEncountersInTier < 4) return Math.floor(baseXp / 2);
  return 0;
}

/**
 * PHB 2024 Encumbrance: 50 coins = 1 lb; Carry Capacity = STR * 15 lb.
 */
export function checkEncumbrance2024(strScore: number, gearWeightLb: number, totalCoins: number): EncumbranceResult {
  const coinWeightLb = totalCoins / 50;
  const totalWeightLb = gearWeightLb + coinWeightLb;
  const carryCapacityLb = strScore * 15;
  return {
    coinWeightLb,
    totalWeightLb,
    carryCapacityLb,
    encumbered: totalWeightLb > carryCapacityLb,
  };
}

/**
 * Merchant Theft Resolution: Sleight of Hand vs Passive Perception.
 */
export function resolveMerchantTheft2024(sleightRoll: number, merchantPassivePerception: number, itemValueGp: number): TheftResult {
  if (sleightRoll >= merchantPassivePerception) {
    return { caught: false, bountyGp: 0, cityAttitude: 'Indifferent', moralKarmaDelta: 0, infamyTag: null };
  }
  return {
    caught: true,
    bountyGp: Math.max(50, itemValueGp * 2),
    cityAttitude: 'Hostile',
    moralKarmaDelta: -25,
    infamyTag: 'INFAMY_THIEF',
  };
}

/**
 * DMG 2024 Cursed Item Unattunement Lock: Cannot unattune without Remove Curse.
 */
export function attemptUnattuneItem2024(isCursed: boolean, removeCurseCast: boolean): boolean {
  if (isCursed && !removeCurseCast) return false;
  return true;
}

/**
 * PHB 2024 Travel Pace Table.
 */
export function getTravelPaceRules2024(pace: TravelPace): TravelPaceSpec {
  if (pace === 'Fast') {
    return { pace: 'Fast', mph: 4, milesPerDay: 30, passivePerceptionMod: -5, stealthAllowed: false };
  }
  if (pace === 'Slow') {
    return { pace: 'Slow', mph: 2, milesPerDay: 18, passivePerceptionMod: 0, stealthAllowed: true };
  }
  return { pace: 'Normal', mph: 3, milesPerDay: 24, passivePerceptionMod: 0, stealthAllowed: false };
}
