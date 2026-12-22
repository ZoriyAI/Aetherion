// AETHERION: Voice of Worlds — World-First Diegetic Metamorphosis, 12 Classes, 10 Species & Moral Inclination Engine (v15.0)
// Executed on Node.js server; bit-for-bit verified against Python CI.

export type RealityCeiling = 'unbounded' | 'grounded_tactical';
export type DamageType =
  | 'Acid' | 'Bludgeoning' | 'Cold' | 'Fire' | 'Force' | 'Lightning'
  | 'Necrotic' | 'Piercing' | 'Poison' | 'Psychic' | 'Radiant' | 'Slashing' | 'Thunder';
export type CreatureType =
  | 'Aberration' | 'Beast' | 'Celestial' | 'Construct' | 'Dragon' | 'Elemental'
  | 'Fey' | 'Fiend' | 'Giant' | 'Humanoid' | 'Monstrosity' | 'Ooze' | 'Plant' | 'Undead';
export type PhysicalFormTag =
  | 'handheld_one_handed' | 'handheld_two_handed' | 'handheld_versatile'
  | 'worn_armor' | 'worn_accessory' | 'consumable_external' | 'intangible_internal';

export interface WorldOntology {
  worldId: string;
  worldName: string;
  powerParadigm: string;
  suppressionRule: string;
  realityCeiling: RealityCeiling;
  currencyName: string;
  shortRestName: string;
  longRestName: string;
  attunementName: string;
  tabooLexicon: string[];
  damageManifestations: Record<DamageType, string>;
}

export interface ClassSkeleton {
  canonicalId: string;
  hitDie: number;
  primaryAbilities: string[];
  savingThrows: [string, string];
  armorTraining: string[];
  weaponProficiencies: string[];
  weaponMasteryL1: number;
  casterType: 'full' | 'half_round_up' | 'pact' | 'none';
  roleTag: string;
  signatureFeatureIds: string[];
}

export interface SpeciesSkeleton {
  canonicalId: string;
  sizeOptions: ('Small' | 'Medium')[];
  baseSpeedFt: number;
  darkvisionFt: number;
  mechanicalTraits: string[];
  defaultGoodEvilTendency: number; // -100 (Evil) .. +100 (Good)
  defaultLawChaosTendency: number; // -100 (Chaos) .. +100 (Law)
}

export interface WorldClassCard {
  canonicalId: string;
  diegeticName: string;
  tagline: string;
  playerDescription: string;
  combatStyle: string;
  weaponsAndGear: string;
  keySkills: string[];
  signatureFeatures: string[];
  subclassPreviews: string[];
}

export interface WorldSpeciesCard {
  canonicalId: string;
  diegeticName: string;
  appearanceAndOrigin: string;
  diegeticTraits: string[];
  culturalGoodEvil: number; // -100..+100
  culturalLawChaos: number; // -100..+100
  socialReputationSummary: string;
  startingNpcBias: number; // -15..+15
}

export interface MechanicalInvariant {
  canonicalId: string;
  requiresHandheld?: boolean;
  disarmable?: boolean;
  twoHanded?: boolean;
  damageType?: DamageType;
  creatureType?: CreatureType;
}

export interface DiegeticEntry {
  canonicalId: string;
  diegeticName: string;
  description: string;
  physicalForm?: PhysicalFormTag;
  creatureType?: CreatureType;
  damageKeywords?: string[];
  aliases?: string[];
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export interface SpeciesMoralReaction {
  initialAttitudeDelta: number;
  contrastMode: 'aligned_with_stereotype' | 'noble_rebel_contrast' | 'betrayal_shock' | 'neutral_baseline';
  reputationGainMultiplier: number;
  reputationLossMultiplier: number;
}

// ============================================================================
// 1. ALL 12 PHB 2024 CLASS SKELETONS (IMMUTABLE MECHANICAL KERNEL)
// ============================================================================
export const PHB_2024_CLASS_SKELETONS: Record<string, ClassSkeleton> = {
  'class:barbarian': {
    canonicalId: 'class:barbarian', hitDie: 12, primaryAbilities: ['STR'], savingThrows: ['STR', 'CON'],
    armorTraining: ['Light', 'Medium', 'Shield'], weaponProficiencies: ['Simple', 'Martial'],
    weaponMasteryL1: 2, casterType: 'none', roleTag: 'frontline_bruiser',
    signatureFeatureIds: ['feat:rage', 'feat:unarmored_defense', 'feat:reckless_attack'],
  },
  'class:bard': {
    canonicalId: 'class:bard', hitDie: 8, primaryAbilities: ['CHA'], savingThrows: ['DEX', 'CHA'],
    armorTraining: ['Light'], weaponProficiencies: ['Simple'],
    weaponMasteryL1: 0, casterType: 'full', roleTag: 'support_controller_face',
    signatureFeatureIds: ['feat:bardic_inspiration', 'feat:spellcasting', 'feat:expertise'],
  },
  'class:cleric': {
    canonicalId: 'class:cleric', hitDie: 8, primaryAbilities: ['WIS'], savingThrows: ['WIS', 'CHA'],
    armorTraining: ['Light', 'Medium', 'Shield'], weaponProficiencies: ['Simple'],
    weaponMasteryL1: 0, casterType: 'full', roleTag: 'healer_protector_caster',
    signatureFeatureIds: ['feat:spellcasting', 'feat:divine_order', 'feat:channel_divinity'],
  },
  'class:druid': {
    canonicalId: 'class:druid', hitDie: 8, primaryAbilities: ['WIS'], savingThrows: ['INT', 'WIS'],
    armorTraining: ['Light', 'Shield'], weaponProficiencies: ['Simple'],
    weaponMasteryL1: 0, casterType: 'full', roleTag: 'environment_controller_shifter',
    signatureFeatureIds: ['feat:spellcasting', 'feat:primal_order', 'feat:wild_shape'],
  },
  'class:fighter': {
    canonicalId: 'class:fighter', hitDie: 10, primaryAbilities: ['STR', 'DEX'], savingThrows: ['STR', 'CON'],
    armorTraining: ['Light', 'Medium', 'Heavy', 'Shield'], weaponProficiencies: ['Simple', 'Martial'],
    weaponMasteryL1: 3, casterType: 'none', roleTag: 'tactical_martial_striker',
    signatureFeatureIds: ['feat:fighting_style', 'feat:second_wind', 'feat:action_surge', 'feat:tactical_mind'],
  },
  'class:monk': {
    canonicalId: 'class:monk', hitDie: 8, primaryAbilities: ['DEX', 'WIS'], savingThrows: ['STR', 'DEX'],
    armorTraining: ['None'], weaponProficiencies: ['Simple', 'Martial_Light'],
    weaponMasteryL1: 0, casterType: 'none', roleTag: 'mobile_skirmisher_disruptor',
    signatureFeatureIds: ['feat:martial_arts', 'feat:focus_points', 'feat:deflect_attacks'],
  },
  'class:paladin': {
    canonicalId: 'class:paladin', hitDie: 10, primaryAbilities: ['STR', 'CHA'], savingThrows: ['WIS', 'CHA'],
    armorTraining: ['Light', 'Medium', 'Heavy', 'Shield'], weaponProficiencies: ['Simple', 'Martial'],
    weaponMasteryL1: 2, casterType: 'half_round_up', roleTag: 'armored_vanguard_burst',
    signatureFeatureIds: ['feat:lay_on_hands', 'feat:divine_smite', 'feat:aura_of_protection'],
  },
  'class:ranger': {
    canonicalId: 'class:ranger', hitDie: 10, primaryAbilities: ['DEX', 'WIS'], savingThrows: ['STR', 'DEX'],
    armorTraining: ['Light', 'Medium', 'Shield'], weaponProficiencies: ['Simple', 'Martial'],
    weaponMasteryL1: 2, casterType: 'half_round_up', roleTag: 'scout_hunter_ranged_skirmisher',
    signatureFeatureIds: ['feat:favored_enemy', 'feat:deft_explorer', 'feat:spellcasting'],
  },
  'class:rogue': {
    canonicalId: 'class:rogue', hitDie: 8, primaryAbilities: ['DEX'], savingThrows: ['DEX', 'INT'],
    armorTraining: ['Light'], weaponProficiencies: ['Simple', 'Martial_Finesse_Light'],
    weaponMasteryL1: 2, casterType: 'none', roleTag: 'stealth_precision_specialist',
    signatureFeatureIds: ['feat:sneak_attack', 'feat:expertise', 'feat:cunning_action', 'feat:cunning_strike'],
  },
  'class:sorcerer': {
    canonicalId: 'class:sorcerer', hitDie: 6, primaryAbilities: ['CHA'], savingThrows: ['CON', 'CHA'],
    armorTraining: ['None'], weaponProficiencies: ['Simple'],
    weaponMasteryL1: 0, casterType: 'full', roleTag: 'innate_anomaly_blaster',
    signatureFeatureIds: ['feat:innate_sorcery', 'feat:metamagic', 'feat:spellcasting'],
  },
  'class:warlock': {
    canonicalId: 'class:warlock', hitDie: 8, primaryAbilities: ['CHA'], savingThrows: ['WIS', 'CHA'],
    armorTraining: ['Light'], weaponProficiencies: ['Simple'],
    weaponMasteryL1: 0, casterType: 'pact', roleTag: 'short_rest_conduit_striker',
    signatureFeatureIds: ['feat:pact_magic', 'feat:eldritch_invocations', 'feat:pact_boon'],
  },
  'class:wizard': {
    canonicalId: 'class:wizard', hitDie: 6, primaryAbilities: ['INT'], savingThrows: ['INT', 'WIS'],
    armorTraining: ['None'], weaponProficiencies: ['Simple'],
    weaponMasteryL1: 0, casterType: 'full', roleTag: 'ritual_strategist_controller',
    signatureFeatureIds: ['feat:spellbook', 'feat:arcane_recovery', 'feat:ritual_adept'],
  },
};

// ============================================================================
// 2. ALL 10 PHB 2024 SPECIES SKELETONS (EXACT TRAITS + MORAL TENDENCIES)
// ============================================================================
export const PHB_2024_SPECIES_SKELETONS: Record<string, SpeciesSkeleton> = {
  'species:aasimar': {
    canonicalId: 'species:aasimar', sizeOptions: ['Medium', 'Small'], baseSpeedFt: 30, darkvisionFt: 60,
    mechanicalTraits: ['Celestial Resistance (Necrotic, Radiant)', 'Healing Hands (PB d4)', 'Light Cantrip', 'Celestial Revelation (L3)'],
    defaultGoodEvilTendency: 60, defaultLawChaosTendency: 40,
  },
  'species:dragonborn': {
    canonicalId: 'species:dragonborn', sizeOptions: ['Medium'], baseSpeedFt: 30, darkvisionFt: 60,
    mechanicalTraits: ['Draconic Ancestry Resistance', 'Breath Weapon (replaces 1 attack)', 'Draconic Flight (L5, 10 min)'],
    defaultGoodEvilTendency: 10, defaultLawChaosTendency: 50,
  },
  'species:dwarf': {
    canonicalId: 'species:dwarf', sizeOptions: ['Medium'], baseSpeedFt: 30, darkvisionFt: 120,
    mechanicalTraits: ['Dwarven Resilience (Poison Res + Adv)', 'Dwarven Toughness (+1 HP/level)', 'Stonecunning (Tremorsense 60ft)'],
    defaultGoodEvilTendency: 25, defaultLawChaosTendency: 65,
  },
  'species:elf': {
    canonicalId: 'species:elf', sizeOptions: ['Medium'], baseSpeedFt: 30, darkvisionFt: 60,
    mechanicalTraits: ['Fey Ancestry (Adv vs Charmed)', 'Trance (4h Long Rest)', 'Keen Senses (+1 Skill)', 'Elven Lineage Spells'],
    defaultGoodEvilTendency: 15, defaultLawChaosTendency: -35,
  },
  'species:gnome': {
    canonicalId: 'species:gnome', sizeOptions: ['Small'], baseSpeedFt: 30, darkvisionFt: 60,
    mechanicalTraits: ['Gnomish Cunning (Adv on INT/WIS/CHA saves)', 'Gnomish Lineage (Forest/Rock innate magic)'],
    defaultGoodEvilTendency: 35, defaultLawChaosTendency: -15,
  },
  'species:goliath': {
    canonicalId: 'species:goliath', sizeOptions: ['Medium'], baseSpeedFt: 35, darkvisionFt: 0,
    mechanicalTraits: ['Giant Ancestry (PB/day boon)', 'Powerful Build', 'Large Form (L5, +10ft Speed, Adv STR)'],
    defaultGoodEvilTendency: 0, defaultLawChaosTendency: 20,
  },
  'species:halfling': {
    canonicalId: 'species:halfling', sizeOptions: ['Small'], baseSpeedFt: 30, darkvisionFt: 0,
    mechanicalTraits: ['Luck (reroll natural 1 on d20 Test)', 'Brave (Adv vs Frightened)', 'Halfling Nimbleness', 'Naturally Stealthy'],
    defaultGoodEvilTendency: 40, defaultLawChaosTendency: 10,
  },
  'species:human': {
    canonicalId: 'species:human', sizeOptions: ['Medium', 'Small'], baseSpeedFt: 30, darkvisionFt: 0,
    mechanicalTraits: ['Resourceful (Heroic Inspiration every Long Rest)', 'Skillful (+1 Skill)', 'Versatile (+1 Origin Feat)'],
    defaultGoodEvilTendency: 0, defaultLawChaosTendency: 0,
  },
  'species:orc': {
    canonicalId: 'species:orc', sizeOptions: ['Medium'], baseSpeedFt: 30, darkvisionFt: 120,
    mechanicalTraits: ['Adrenaline Rush (BA Dash + PB Temp HP, Short Rest)', 'Relentless Endurance (drop to 1 HP instead of 0, 1/Long Rest)'],
    defaultGoodEvilTendency: -20, defaultLawChaosTendency: -40,
  },
  'species:tiefling': {
    canonicalId: 'species:tiefling', sizeOptions: ['Medium', 'Small'], baseSpeedFt: 30, darkvisionFt: 60,
    mechanicalTraits: ['Fiendish Legacy (Resistance + L1/L3/L5 spells)', 'Otherworldly Presence (Thaumaturgy)'],
    defaultGoodEvilTendency: -35, defaultLawChaosTendency: -30,
  },
};

// ============================================================================
// 3. DAMAGE-PHYSICS CONFLICT MAP (ANTI-CONTRADICTION GATE)
// ============================================================================
const FORBIDDEN_DAMAGE_CONFLICTS: Partial<Record<DamageType, string[]>> = {
  Fire: ['кислот', 'ледян', 'крио', 'мороз', 'acid', 'frost', 'cryo'],
  Cold: ['огн', 'термит', 'плазм', 'кислот', 'fire', 'thermite', 'acid'],
  Acid: ['ледян', 'мороз', 'крио', 'молн', 'frost', 'cryo', 'lightning'],
  Lightning: ['кислот', 'яд', 'токсин', 'мороз', 'acid', 'poison', 'frost'],
};

// ============================================================================
// 4. DETERMINISTIC ANTI-LEAK & INVARIANT VALIDATOR
// ============================================================================
export function validateDiegeticProjection(
  ontology: WorldOntology,
  entry: DiegeticEntry,
  invariant: MechanicalInvariant,
  existingNames: Set<string> = new Set()
): ValidationResult {
  const errors: string[] = [];
  const combinedText = `${entry.diegeticName} ${entry.description}`.toLowerCase();

  // 1. Taboo Lexicon Leak Check
  for (const taboo of ontology.tabooLexicon) {
    const t = taboo.trim().toLowerCase();
    if (!t) continue;
    // Word-boundary / stem check (supports Cyrillic & Latin)
    const pattern = new RegExp(`(^|[^a-zа-яё0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
    if (pattern.test(combinedText)) {
      errors.push(`TABOO_LEAK: forbidden term "${taboo}" found in "${entry.diegeticName}"`);
    }
  }

  // 2. Physical / Hand / Disarm Invariant
  if ((invariant.requiresHandheld || invariant.disarmable) && entry.physicalForm === 'intangible_internal') {
    errors.push(`HAND_DISARM_INVARIANT: "${entry.canonicalId}" must be handheld/disarmable, cannot be intangible_internal`);
  }
  if (invariant.twoHanded && entry.physicalForm && entry.physicalForm !== 'handheld_two_handed') {
    errors.push(`TWO_HANDED_INVARIANT: "${entry.canonicalId}" requires handheld_two_handed, got ${entry.physicalForm}`);
  }

  // 3. Creature-Type Invariant
  if (invariant.creatureType && entry.creatureType && invariant.creatureType !== entry.creatureType) {
    errors.push(`CREATURE_TYPE_MISMATCH: skeleton is ${invariant.creatureType}, projected as ${entry.creatureType}`);
  }

  // 4. Damage-Physics Invariant
  if (invariant.damageType) {
    const forbidden = FORBIDDEN_DAMAGE_CONFLICTS[invariant.damageType] || [];
    for (const badStem of forbidden) {
      if (combinedText.includes(badStem)) {
        errors.push(`DAMAGE_PHYSICS_CONFLICT: ${invariant.damageType} effect contains conflicting stem "${badStem}"`);
      }
    }
  }

  // 5. Uniqueness
  const normName = entry.diegeticName.trim().toLowerCase();
  if (!normName) {
    errors.push('EMPTY_NAME: diegeticName cannot be empty');
  } else if (existingNames.has(normName)) {
    errors.push(`DUPLICATE_NAME: "${entry.diegeticName}" already assigned to another canonical ID`);
  }

  return { valid: errors.length === 0, errors };
}

export function validateWorldClassCard(ontology: WorldOntology, card: WorldClassCard): ValidationResult {
  const errors: string[] = [];
  if (!PHB_2024_CLASS_SKELETONS[card.canonicalId]) {
    errors.push(`UNKNOWN_CLASS_SKELETON: ${card.canonicalId}`);
  }
  if (!card.diegeticName.trim() || !card.playerDescription.trim() || !card.combatStyle.trim() || !card.weaponsAndGear.trim()) {
    errors.push(`INCOMPLETE_CLASS_CARD: ${card.canonicalId} missing required player-facing fields`);
  }
  if (card.keySkills.length < 2 || card.signatureFeatures.length < 2 || card.subclassPreviews.length < 2) {
    errors.push(`SPARSE_CLASS_CARD: ${card.canonicalId} needs >=2 skills, features, and subclass previews`);
  }
  const fullText = [
    card.diegeticName, card.tagline, card.playerDescription,
    card.combatStyle, card.weaponsAndGear, ...card.keySkills, ...card.signatureFeatures, ...card.subclassPreviews,
  ].join(' ');
  const baseCheck = validateDiegeticProjection(
    ontology,
    { canonicalId: card.canonicalId, diegeticName: card.diegeticName, description: fullText },
    { canonicalId: card.canonicalId }
  );
  errors.push(...baseCheck.errors);
  return { valid: errors.length === 0, errors };
}

export function validateWorldSpeciesCard(ontology: WorldOntology, card: WorldSpeciesCard): ValidationResult {
  const errors: string[] = [];
  const skel = PHB_2024_SPECIES_SKELETONS[card.canonicalId];
  if (!skel) {
    errors.push(`UNKNOWN_SPECIES_SKELETON: ${card.canonicalId}`);
  } else if (card.diegeticTraits.length < skel.mechanicalTraits.length) {
    errors.push(`MISSING_SPECIES_TRAITS: ${card.canonicalId} has ${card.diegeticTraits.length} traits, skeleton requires ${skel.mechanicalTraits.length}`);
  }
  if (!card.diegeticName.trim() || !card.appearanceAndOrigin.trim() || !card.socialReputationSummary.trim()) {
    errors.push(`INCOMPLETE_SPECIES_CARD: ${card.canonicalId} missing description or social reputation`);
  }
  if (card.culturalGoodEvil < -100 || card.culturalGoodEvil > 100 || card.culturalLawChaos < -100 || card.culturalLawChaos > 100) {
    errors.push(`INVALID_MORAL_RANGE: ${card.canonicalId} moral axes must be in [-100, 100]`);
  }
  const fullText = [card.diegeticName, card.appearanceAndOrigin, card.socialReputationSummary, ...card.diegeticTraits].join(' ');
  const baseCheck = validateDiegeticProjection(
    ontology,
    { canonicalId: card.canonicalId, diegeticName: card.diegeticName, description: fullText },
    { canonicalId: card.canonicalId }
  );
  errors.push(...baseCheck.errors);
  return { valid: errors.length === 0, errors };
}

// ============================================================================
// 5. SPECIES MORAL INCLINATION & SOCIAL KARMA ENGINE
// ============================================================================
export function evaluateSpeciesMoralReaction(
  speciesCard: WorldSpeciesCard,
  playerGoodEvilKarma: number, // -100..+100
  npcFactionGoodEvil: number,  // -100 (Evil faction) .. +100 (Good faction)
  followsCulturalPath: boolean
): SpeciesMoralReaction {
  // Base initial bias from how the NPC faction views this species' cultural reputation
  const alignmentSimilarity = (speciesCard.culturalGoodEvil * npcFactionGoodEvil) / 10000; // -1..+1
  const rawBias = Math.round(alignmentSimilarity * 12) + (followsCulturalPath ? 3 : -2);
  const initialAttitudeDelta = Math.max(-15, Math.min(15, rawBias));

  // Detect Moral Contrast ("defying stereotype" vs "betrayal shock")
  if (speciesCard.culturalGoodEvil <= -20 && playerGoodEvilKarma >= 25 && npcFactionGoodEvil >= 20) {
    return {
      initialAttitudeDelta,
      contrastMode: 'noble_rebel_contrast',
      reputationGainMultiplier: 1.25,
      reputationLossMultiplier: 1.0,
    };
  }
  if (speciesCard.culturalGoodEvil >= 25 && playerGoodEvilKarma <= -25 && npcFactionGoodEvil >= 20) {
    return {
      initialAttitudeDelta,
      contrastMode: 'betrayal_shock',
      reputationGainMultiplier: 0.85,
      reputationLossMultiplier: 1.35,
    };
  }
  if (Math.sign(speciesCard.culturalGoodEvil) === Math.sign(playerGoodEvilKarma) && Math.abs(speciesCard.culturalGoodEvil) >= 20) {
    return {
      initialAttitudeDelta,
      contrastMode: 'aligned_with_stereotype',
      reputationGainMultiplier: 1.1,
      reputationLossMultiplier: 1.0,
    };
  }
  return {
    initialAttitudeDelta,
    contrastMode: 'neutral_baseline',
    reputationGainMultiplier: 1.0,
    reputationLossMultiplier: 1.0,
  };
}

// ============================================================================
// 6. BILINGUAL VOICE/TEXT INTENT RESOLVER (DIEGETIC + CANONICAL ALIASES)
// ============================================================================
function stemToken(word: string): string {
  const w = word.toLowerCase().replace(/[^a-zа-яё0-9]/g, '');
  if (w.length >= 7) return w.slice(0, w.length - 2);
  if (w.length >= 5) return w.slice(0, w.length - 1);
  return w;
}

function phraseMatchesUtterance(utterance: string, phrase: string): boolean {
  const q = utterance.toLowerCase();
  const p = phrase.trim().toLowerCase();
  if (!p) return false;
  if (q.includes(p)) return true;
  const qTokens = q.split(/[^a-zа-яё0-9]+/).filter(Boolean).map(stemToken);
  const pTokens = p.split(/[^a-zа-яё0-9]+/).filter(Boolean).map(stemToken);
  if (pTokens.length === 0) return false;
  return pTokens.every(pt => pt.length >= 3 && qTokens.some(qt => qt.startsWith(pt) || pt.startsWith(qt)));
}

export function resolveIntentToCanonicalId(
  utterance: string,
  lexicon: DiegeticEntry[]
): string | null {
  const q = utterance.trim();
  if (!q) return null;
  for (const entry of lexicon) {
    if (phraseMatchesUtterance(q, entry.diegeticName)) {
      return entry.canonicalId;
    }
  }
  for (const entry of lexicon) {
    for (const alias of entry.aliases || []) {
      if (phraseMatchesUtterance(q, alias)) {
        return entry.canonicalId;
      }
    }
  }
  return null;
}
