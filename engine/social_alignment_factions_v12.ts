// AETHERION: Voice of Worlds — Universal D&D 2024 9-Alignment, Factions, Reputation & Consequences Engine (v12.0)
// 100% NPC-agnostic & procedural: works for ANY creature, NPC, faction, Good/Evil/Lawful/Chaotic/Neutral path.
// Executed on Node.js server; bit-for-bit verified against Python CI.

export type AlignmentCode = 'LG' | 'NG' | 'CG' | 'LN' | 'N' | 'CN' | 'LE' | 'NE' | 'CE';
export type SocialAttitude = 'Friendly' | 'Indifferent' | 'Hostile';
export type InfluenceSkill = 'Persuasion' | 'Intimidation' | 'Deception' | 'Performance' | 'AnimalHandling';
export type DeedCategory =
  | 'RESCUE_OR_MERCY'
  | 'CHARITY_OR_SACRIFICE'
  | 'UPHOLD_LAW_OR_OATH'
  | 'DEFIANCE_OR_LIBERATION'
  | 'PRAGMATIC_DEAL'
  | 'CRUELTY_OR_BETRAYAL'
  | 'CRIME_OR_EXTORTION'
  | 'DARK_PACT_OR_FORBIDDEN';

export type ConsequencePayoffType =
  | 'COMBAT_REINFORCEMENT'
  | 'TACTICAL_SABOTAGE_OR_INTEL'
  | 'FACTION_ACCESS_AND_MARKET'
  | 'SOCIAL_LEVERAGE_TAG'
  | 'NEMESIS_OR_BOUNTY_ESCALATION';

export type ReputationTag =
  | 'MERCIFUL'
  | 'OATHKEEPER'
  | 'REBEL'
  | 'PRAGMATIST'
  | 'RUTHLESS'
  | 'SHADOW_BROKER'
  | 'HERETIC'
  | 'OATHBREAKER';

export interface AlignmentAxes {
  moral: number; // -100 (Evil) .. +100 (Good)
  law: number;   // -100 (Chaotic) .. +100 (Lawful)
}

export interface FactionProfile {
  id: string;
  alignment: AlignmentAxes;
  alliedFactionIds: string[];
  rivalFactionIds: string[];
}

export interface DeedInput {
  deedId: string;
  category: DeedCategory;
  targetFactionId: string;
  magnitude: number;       // 1 (minor) .. 3 (major)
  isPublic: boolean;       // false if covert (Stealth/Deception succeeded with no witnesses)
}

export interface SocialWorldState {
  playerAlignment: AlignmentAxes;
  factionStandings: Record<string, number>; // -100..+100 per factionId
  reputationTags: ReputationTag[];
  resolvedDeedIds: string[];
  pendingConsequences: Array<{ sourceDeedId: string; type: ConsequencePayoffType; factionId: string }>;
}

export interface InfluenceCheckResult {
  attitude: SocialAttitude;
  dc: number;
  advantageState: 'Advantage' | 'Normal' | 'Disadvantage';
  resonanceScore: number;
}

function clamp100(x: number): number {
  return Math.max(-100, Math.min(100, Math.round(x)));
}

/**
 * Maps continuous 2-axis (-100..+100) coordinates to the 9 canonical PHB 2024 Alignments.
 */
export function getAlignmentCode2024(axes: AlignmentAxes): AlignmentCode {
  const lawChar = axes.law >= 30 ? 'L' : axes.law <= -30 ? 'C' : 'N';
  const moralChar = axes.moral >= 30 ? 'G' : axes.moral <= -30 ? 'E' : 'N';
  if (lawChar === 'N' && moralChar === 'N') return 'N';
  return (lawChar + moralChar) as AlignmentCode;
}

/**
 * Computes symmetric Alignment Resonance between the player and ANY NPC or Faction (-100..+100).
 * Evil NPCs sympathize with Evil players; Good NPCs sympathize with Good players;
 * Lawful Evil respects Lawful discipline even across moral lines, etc.
 */
export function computeAlignmentResonance2024(player: AlignmentAxes, npc: AlignmentAxes): number {
  const moralDist = Math.abs(player.moral - npc.moral); // 0..200
  const lawDist = Math.abs(player.law - npc.law);       // 0..200
  // Moral axis carries 65% weight, Law/Chaos axis carries 35% weight
  const weightedDist = 0.65 * moralDist + 0.35 * lawDist; // 0..200
  return Math.round(100 - weightedDist); // +100 (identical) .. -100 (diametrically opposed)
}

/**
 * Resolves PHB 2024 Social Attitude & Influence Advantage/Disadvantage using:
 * - Alignment Resonance + Faction Standing
 * - Dynamic ReputationTags (e.g. RUTHLESS grants Adv on Intimidation, Disadv on Persuasion vs Good)
 * - Strict PHB 2024 rule: ANY Advantage + ANY Disadvantage cancel out to 'Normal'.
 */
export function resolveInfluenceWithTags2024(
  player: AlignmentAxes,
  playerTags: ReputationTag[],
  npcAlignment: AlignmentAxes,
  npcIntScore: number,
  factionStanding: number,
  skill: InfluenceSkill
): InfluenceCheckResult {
  const resonance = computeAlignmentResonance2024(player, npcAlignment);
  const combined = Math.round(0.55 * factionStanding + 0.45 * resonance);
  const attitude: SocialAttitude = combined >= 25 ? 'Friendly' : combined <= -25 ? 'Hostile' : 'Indifferent';
  const dc = Math.max(15, npcIntScore);

  let hasAdv = attitude === 'Friendly';
  let hasDisadv = attitude === 'Hostile';

  const npcIsGood = npcAlignment.moral >= 30;
  const npcIsEvil = npcAlignment.moral <= -30;
  const npcIsLawful = npcAlignment.law >= 30;

  if (playerTags.includes('RUTHLESS')) {
    if (skill === 'Intimidation') hasAdv = true;
    if (skill === 'Persuasion' && npcIsGood) hasDisadv = true;
  }
  if (playerTags.includes('MERCIFUL')) {
    if (skill === 'Persuasion' && npcIsGood) hasAdv = true;
    if (skill === 'Intimidation' && npcIsEvil) hasDisadv = true;
  }
  if (playerTags.includes('OATHKEEPER') && npcIsLawful && skill === 'Persuasion') {
    hasAdv = true;
  }
  if (playerTags.includes('OATHBREAKER') && skill === 'Persuasion') {
    hasDisadv = true;
  }
  if (playerTags.includes('SHADOW_BROKER') && skill === 'Deception' && !npcIsLawful) {
    hasAdv = true;
  }

  // Strict PHB 2024 Advantage/Disadvantage cancellation rule
  let advantageState: 'Advantage' | 'Normal' | 'Disadvantage' = 'Normal';
  if (hasAdv && !hasDisadv) advantageState = 'Advantage';
  else if (hasDisadv && !hasAdv) advantageState = 'Disadvantage';

  return { attitude, dc, advantageState, resonanceScore: resonance };
}

/**
 * Evaluates ANY procedural moral/social deed across the world:
 * - Shifts 2-axis Alignment (Moral + Law)
 * - Updates target faction standing AND applies Inter-Faction Ripple (allies +, rivals -) if isPublic=true
 * - Prevents simultaneous max standing with mutually hostile rival factions
 * - Attaches ReputationTag & schedules an appropriate non-hardcoded ConsequencePayoffType
 */
export function evaluateSocialDeed2024(
  state: SocialWorldState,
  deed: DeedInput,
  factions: FactionProfile[]
): SocialWorldState {
  const next: SocialWorldState = {
    playerAlignment: { ...state.playerAlignment },
    factionStandings: { ...state.factionStandings },
    reputationTags: [...state.reputationTags],
    resolvedDeedIds: [...state.resolvedDeedIds],
    pendingConsequences: [...state.pendingConsequences],
  };

  if (next.resolvedDeedIds.includes(deed.deedId)) {
    return next;
  }
  next.resolvedDeedIds.push(deed.deedId);

  const mag = Math.max(1, Math.min(3, deed.magnitude));
  let dMoral = 0;
  let dLaw = 0;
  let tag: ReputationTag | null = null;
  let payoff: ConsequencePayoffType = 'SOCIAL_LEVERAGE_TAG';

  if (deed.category === 'RESCUE_OR_MERCY') {
    dMoral = 10 * mag; dLaw = 2 * mag; tag = 'MERCIFUL'; payoff = 'COMBAT_REINFORCEMENT';
  } else if (deed.category === 'CHARITY_OR_SACRIFICE') {
    dMoral = 12 * mag; dLaw = 3 * mag; tag = 'MERCIFUL'; payoff = 'FACTION_ACCESS_AND_MARKET';
  } else if (deed.category === 'UPHOLD_LAW_OR_OATH') {
    dMoral = 3 * mag; dLaw = 12 * mag; tag = 'OATHKEEPER'; payoff = 'FACTION_ACCESS_AND_MARKET';
  } else if (deed.category === 'DEFIANCE_OR_LIBERATION') {
    dMoral = 6 * mag; dLaw = -12 * mag; tag = 'REBEL'; payoff = 'TACTICAL_SABOTAGE_OR_INTEL';
  } else if (deed.category === 'PRAGMATIC_DEAL') {
    dMoral = 0; dLaw = 0; tag = 'PRAGMATIST'; payoff = 'TACTICAL_SABOTAGE_OR_INTEL';
  } else if (deed.category === 'CRUELTY_OR_BETRAYAL') {
    dMoral = -14 * mag; dLaw = -6 * mag; tag = 'RUTHLESS'; payoff = 'NEMESIS_OR_BOUNTY_ESCALATION';
  } else if (deed.category === 'CRIME_OR_EXTORTION') {
    dMoral = -8 * mag; dLaw = -12 * mag; tag = 'SHADOW_BROKER'; payoff = 'FACTION_ACCESS_AND_MARKET';
  } else if (deed.category === 'DARK_PACT_OR_FORBIDDEN') {
    dMoral = -15 * mag; dLaw = -4 * mag; tag = 'HERETIC'; payoff = 'COMBAT_REINFORCEMENT';
  }

  next.playerAlignment.moral = clamp100(next.playerAlignment.moral + dMoral);
  next.playerAlignment.law = clamp100(next.playerAlignment.law + dLaw);

  if (tag && !next.reputationTags.includes(tag)) {
    next.reputationTags.push(tag);
  }

  const target = factions.find(f => f.id === deed.targetFactionId);
  const directDelta = 15 * mag;
  if (target) {
    const cur = next.factionStandings[target.id] ?? 0;
    next.factionStandings[target.id] = clamp100(cur + directDelta);

    // Public deeds trigger Inter-Faction Ripple; covert deeds (isPublic=false) stay hidden!
    if (deed.isPublic) {
      for (const allyId of target.alliedFactionIds) {
        const aCur = next.factionStandings[allyId] ?? 0;
        next.factionStandings[allyId] = clamp100(aCur + Math.round(directDelta * 0.25));
      }
      for (const rivalId of target.rivalFactionIds) {
        const rCur = next.factionStandings[rivalId] ?? 0;
        next.factionStandings[rivalId] = clamp100(rCur - Math.round(directDelta * 0.50));
        // Anti-friend-with-everyone hard guard: if target standing >= 50, rival cannot stay Friendly (> 20)
        if (next.factionStandings[target.id] >= 50 && next.factionStandings[rivalId] > 20) {
          next.factionStandings[rivalId] = 20;
        }
      }
    }
  }

  next.pendingConsequences.push({
    sourceDeedId: deed.deedId,
    type: payoff,
    factionId: deed.targetFactionId,
  });

  return next;
}
