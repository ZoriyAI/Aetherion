export const CANONICAL_TAXONOMY = {
  weapon: ['simple_melee', 'simple_ranged', 'martial_melee', 'martial_ranged'],
  armor: ['light', 'medium', 'heavy', 'shield'],
  gear: ['adventuring_gear', 'tool', 'consumable', 'container', 'mount', 'trade_good', 'vehicle'],
  magic_item: ['wondrous_item', 'potion', 'scroll', 'ring', 'rod', 'staff', 'wand', 'weapon', 'armor'],
  spell: ['cantrip', 'leveled_1_3', 'leveled_4_6', 'leveled_7_9'],
  monster: [
    'aberration', 'beast', 'celestial', 'construct', 'dragon', 'elemental',
    'fey', 'fiend', 'giant', 'humanoid', 'monstrosity', 'ooze', 'plant', 'undead'
  ],
  rule_taxonomy: ['weapon_mastery', 'condition', 'damage_type', 'skill', 'language',
    'ability', 'action', 'alignment', 'area_of_effect', 'attitude', 'background', 'carrying_capacity', 'class', 'class_feature', 'crafting', 'creature_profile', 'currency', 'currency_reference', 'daily_food', 'daily_water', 'feat', 'food_and_drink', 'hazard', 'hireling', 'illumination_reference', 'lifestyle', 'lodging', 'magical_contagion', 'object_damage_rule', 'object_interaction', 'object_material_ac', 'object_size_hp', 'poison', 'rest_rule', 'rule', 'scroll_crafting_cost', 'service_rule', 'species', 'spellcasting_service', 'subclass', 'subclass_feature', 'transport_service', 'trap', 'travel_pace', 'travel_rule', 'vision_rule', 'weapon_property'],
  bastion_facility: ['basic_facility', 'special_facility_l5', 'special_facility_l9', 'special_facility_l13', 'special_facility_l17'],
  hazard: ['trap', 'environmental_hazard', 'magic_zone'],
} as const;

export type EntityDomain = keyof typeof CANONICAL_TAXONOMY;

export const ALLOWED_BIOMES = [
  'arctic', 'coastal', 'desert', 'forest', 'grassland', 'hill',
  'mountain', 'planar', 'swamp', 'underdark', 'underwater', 'urban', 'any'
] as const;

/** Official PHB/DMG 2024 RUS terminology drift detector (forbidden machine-translation calques). */
function wholeTerm(pattern: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${pattern})(?![\\p{L}\\p{N}_])`, 'iu');
}
export const RU_TERMINOLOGY_RULES: Array<{ badPattern: RegExp; expectedTerm: string; code: string }> = [
  { badPattern: wholeTerm('бросок\\s+спасения|спасительный\\s+бросок'), expectedTerm: 'спасбросок', code: 'TERM_SAVING_THROW' },
  { badPattern: wholeTerm('класс\\s+брони'), expectedTerm: 'Класс Доспеха (КД)', code: 'TERM_ARMOR_CLASS' },
  { badPattern: wholeTerm('дисадвантаж|дизадвантаж'), expectedTerm: 'Помеха', code: 'TERM_DISADVANTAGE' },
  { badPattern: wholeTerm('адвантаж'), expectedTerm: 'Преимущество', code: 'TERM_ADVANTAGE' },
  { badPattern: wholeTerm('очки\\s+жизни|хитпоинты'), expectedTerm: 'хиты (ХП)', code: 'TERM_HIT_POINTS' },
];

const SUBCATEGORIES: Record<EntityDomain, readonly string[]> = {
  weapon: ['cleave','graze','nick','push','sap','slow','topple','vex'],
  armor: ['bonus_ac_2'],
  gear: [],
  magic_item: ['common','uncommon','rare','very_rare','legendary','artifact','varies'],
  spell: ['abjuration','conjuration','divination','enchantment','evocation','illusion','necromancy','transmutation'],
  monster: ['tier1_cr0_4','tier2_cr5_10','tier3_cr11_16','tier4_cr17_30'],
  rule_taxonomy: [], bastion_facility: [], hazard: [],
};
export function isValidSubcategory(domain: EntityDomain, category: string, subcategory: string): boolean {
  if (!Object.hasOwn(CANONICAL_TAXONOMY, domain)) return false;
  return (isValidCategory(domain, category) || category === 'uncategorized') &&
    (subcategory === 'general' || (category !== 'uncategorized' && Boolean(SUBCATEGORIES[domain]?.includes(subcategory))));
}
export function isValidBiome(biome: string): boolean {
  return (ALLOWED_BIOMES as readonly string[]).includes(biome);
}

export function isValidCategory(domain: EntityDomain, category: string): boolean {
  if (!Object.hasOwn(CANONICAL_TAXONOMY, domain)) return false;
  const allowed = CANONICAL_TAXONOMY[domain] as readonly string[] | undefined;
  return Boolean(allowed && allowed.includes(category));
}

export function detectRuTerminologyDrift(textRu: string): Array<{ code: string; expectedTerm: string; matched: string }> {
  const issues: Array<{ code: string; expectedTerm: string; matched: string }> = [];
  for (const rule of RU_TERMINOLOGY_RULES) {
    const m = textRu.match(rule.badPattern);
    if (m) {
      issues.push({ code: rule.code, expectedTerm: rule.expectedTerm, matched: m[0] });
    }
  }
  return issues;
}

export function looksUntranslatedEnglish(textRu: string, textEn: string): boolean {
  const cleanRu = textRu.normalize('NFKC').trim();
  const cleanEn = textEn.normalize('NFKC').trim();
  if (!cleanRu) return true;
  if (cleanRu.toLowerCase() === cleanEn.toLowerCase() && /\p{Script=Latin}/u.test(cleanRu)) return true;
  const cyrillicCount = (cleanRu.match(/\p{Script=Cyrillic}/gu) ?? []).length;
  const latinCount = (cleanRu.match(/\p{Script=Latin}/gu) ?? []).length;
  return cyrillicCount === 0 && latinCount >= 3;
}

export function inferCategory(domain: EntityDomain, rawCategory: string | undefined, payload: Record<string, unknown>): string {
  const norm = (rawCategory ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (isValidCategory(domain, norm)) return norm;
  if (domain === 'spell' && typeof payload.level === 'number' && Number.isInteger(payload.level) && payload.level >= 0 && payload.level <= 9) {
    if (payload.level === 0) return 'cantrip';
    if (payload.level <= 3) return 'leveled_1_3';
    if (payload.level <= 6) return 'leveled_4_6';
    return 'leveled_7_9';
  }
  if (domain === 'armor' && norm.includes('shield')) return 'shield';
  if (domain === 'magic_item' && norm.includes('wondrous')) return 'wondrous_item';
  return 'uncategorized';
}
