import {domainPrefix} from '../catalog-v2/registry.ts';

export type SrdEntityType =
  | 'spell'
  | 'monster'
  | 'weapon'
  | 'armor'
  | 'equipment'
  | 'market'
  | 'rule'
  | 'language'
  | 'monster_action'
  | 'gear'
  | 'magic_item'
  | 'rule_taxonomy'
  | 'bastion_facility'
  | 'hazard';

export interface SrdCandidate {
  entityKey: string;
  entityType: SrdEntityType;
  slug: string;
  nameEn: string;
  nameRu: string;
  shortHintRu: string;
  shortHintEn: string;
  payload: Record<string, unknown>;
}

export type LookupResolution =
  | {
      status: 'resolved';
      matchMode: 'exact' | 'intent_filtered' | 'fts_fallback';
      detectedIntent: SrdEntityType | null;
      entity: SrdCandidate;
      needsClarification: false;
    }
  | {
      status: 'ambiguous';
      detectedIntent: SrdEntityType | null;
      candidates: SrdCandidate[];
      needsClarification: true;
      clarificationPromptRu: string;
      clarificationPromptEn: string;
    }
  | {
      status: 'not_found';
      normalizedQuery: string;
      detectedIntent: SrdEntityType | null;
      needsClarification: false;
    };

const ENTITY_LABEL_RU: Record<SrdEntityType, string> = {
  spell: 'заклинание',
  monster: 'монстр',
  weapon: 'оружие',
  armor: 'снаряжение/броня',
  equipment: 'снаряжение',
  market: 'товар рынка',
  rule: 'правило/свойство',
  language: 'язык',
  monster_action: 'действие монстра',
  gear: 'снаряжение', magic_item: 'магический предмет', rule_taxonomy: 'правило/свойство', bastion_facility: 'помещение бастиона', hazard: 'опасность',
};

const ENTITY_LABEL_EN: Record<SrdEntityType, string> = {
  spell: 'spell',
  monster: 'monster',
  weapon: 'weapon',
  armor: 'armor/shield',
  equipment: 'equipment',
  market: 'market item',
  rule: 'rule/property',
  language: 'language',
  monster_action: 'monster action',
  gear: 'equipment', magic_item: 'magic item', rule_taxonomy: 'rule/property', bastion_facility: 'bastion facility', hazard: 'hazard',
};

function words(expression: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${expression})(?![\\p{L}\\p{N}_])`, 'iu');
}
const INTENT_PATTERNS: Array<{ type: SrdEntityType; pattern: RegExp }> = [
  {type:'market',pattern:words('покупа\\p{L}*|купить|куплю|прода\\p{L}*|товар\\p{L}*|рынок|рынк\\p{L}*|buy|buys|buying|sell|sells|selling|purchase|purchases|purchasing|market')},
  {type:'monster_action',pattern:words('атака\\s+монстр\\p{L}*|действи\\p{L}*\\s+монстр\\p{L}*|monster\\s+action')},
  {type:'spell',pattern:words('каст(?:ую|уешь|ует|уем|уете|уют|овать|овал[аио]?|уй)?|сотвор\\p{L}*|колду\\p{L}*|заклинан\\p{L}*|заговор\\p{L}*|ячейк\\p{L}*|круг\\p{L}*|ритуал\\p{L}*|концентрац\\p{L}*|cast(?:s|ing)?|spell|cantrip|slot|ritual|concentration')},
  {type:'magic_item',pattern:words('магическ\\p{L}*\\s+предмет\\p{L}*|magic\\s+item')},
  {type:'armor',pattern:words('надева\\p{L}*|надет\\p{L}*|надеть|снима\\p{L}*|брон\\p{L}*|доспех\\p{L}*|don|doff|wear\\p{L}*|armor|armour')},
  {type:'weapon',pattern:words('удар\\p{L}*|рукопаш\\p{L}*|оружи\\p{L}*|клинок|weapon|melee|ranged')},
  {type:'equipment',pattern:words('снаряжен\\p{L}*|предмет\\p{L}*|экипир\\p{L}*|беру\\s+в\\s+руку|в\\s+руке|equip\\p{L}*|equipment|gear|item')},
  {type:'monster',pattern:words('монстр\\p{L}*|существ\\p{L}*|статблок\\p{L}*|противник\\p{L}*|бестиар\\p{L}*|хиты|кд|нпс|monster|creature|statblock|enemy|npc')},
  {type:'language',pattern:words('язык\\p{L}*|говор\\p{L}*|перевод\\p{L}*|language|speak|translate')},
  {type:'rule',pattern:words('свойств\\p{L}*|мастерств\\p{L}*|скорост\\p{L}*|правил\\p{L}*|услови\\p{L}*|состояни\\p{L}*|property|mastery|speed|rule|condition')},
];

export function normalizeLookupText(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}_-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectIntentDomain(rawQuery: string): SrdEntityType | null {
  const norm = normalizeLookupText(rawQuery);
  let categoryText = norm;
  const wrapper = /^(?:срд|srd|справочник|покажи|найди|открой|что делает|описание|lookup|find|show|what does)\s+/u;
  while (wrapper.test(categoryText)) categoryText = categoryText.replace(wrapper, '');
  const prefix = domainPrefix(categoryText);
  if (prefix && Object.hasOwn(ENTITY_LABEL_EN, prefix.domain)) return prefix.domain as SrdEntityType;
  for (const entry of INTENT_PATTERNS) {
    if (entry.pattern.test(norm)) {
      return entry.type;
    }
  }
  return null;
}

export function extractTargetPhrase(rawQuery: string): string {
  let norm = normalizeLookupText(rawQuery);
  const stripPrefixes = [
    /^(?:срд|srd|справочник|покажи|найди|открой|что делает|описание|lookup|find|show|what does)\s+/iu,
    /^(?:кастую|кастовать|сотворяю|сотворить|колдую|заклинание|заговор|надеваю|надеть|экипирую|экипировать|покупаю|купить|куплю|продаю|продать|товар|рынок|беру в руку|в руке|броня|доспехи|снаряжение|предмет|оружие|монстр|существо|статблок|язык|правило|свойство|состояние|cast|spell|cantrip|equip|equipment|gear|item|don|doff|wear|buy|sell|purchase|market item|market|armor|armour|weapon|monster|creature|statblock|language|rule|property|magic item)\s+/iu,
  ];
  const stripSuffix = /\s+(?:заклинание|заговор|броня|доспехи|снаряжение|предмет|оружие|монстр|существо|язык|правило|свойство|spell|cantrip|armor|armour|equipment|gear|item|weapon|monster|creature|language|rule|property|magic item|товар|рынок|market item|market)$/iu;
  let changed = true;
  while (changed) {
    changed = false;
    for (const rx of [...stripPrefixes,stripSuffix]) {
      const next = norm.replace(rx, '').trim();
      if (next !== norm) {
        norm = next;
        changed = true;
      }
    }
  }
  const prefix = domainPrefix(norm);
  if (prefix) return prefix.target;
  return norm;
}

/** The same eligibility boundary applies before exact preference and fallback limits. */
export function matchesLookupIntent(candidate: SrdCandidate, intent: SrdEntityType | null): boolean {
  const equipmentTypes: readonly SrdEntityType[] = ['equipment','gear','armor','weapon','magic_item'];
  return !intent || candidate.entityType === intent ||
    (intent === 'equipment' && equipmentTypes.includes(candidate.entityType)) ||
    (intent === 'armor' && candidate.entityType === 'equipment') ||
    (intent === 'rule' && candidate.entityType === 'rule_taxonomy');
}

export function formatDisambiguationPrompt(
  candidates: SrdCandidate[],
  locale: 'ru' | 'en'
): string {
  if (locale === 'en') {
    const items = candidates
      .map((c) => `${ENTITY_LABEL_EN[c.entityType]} "${c.nameEn}"${c.shortHintEn.trim() ? ` (${c.shortHintEn.trim()})` : ''}`)
      .join(' or ');
    return `Clarify which entry you mean: ${items}?`;
  }
  const items = candidates
    .map((c) => `${ENTITY_LABEL_RU[c.entityType]} «${c.nameRu.trim() || c.nameEn}»${c.shortHintRu.trim() ? ` (${c.shortHintRu.trim()})` : ''}`)
    .join(' или ');
  return `Уточни, что именно нужно: ${items}?`;
}

export function resolveCandidatesWithDisambiguation(
  rawQuery: string,
  exactMatches: SrdCandidate[],
  ftsFallbackMatches: SrdCandidate[] = []
): LookupResolution {
  const normalizedQuery = extractTargetPhrase(rawQuery);
  const detectedIntent = detectIntentDomain(rawQuery);

  const exactDistinct = [...new Map(exactMatches.map(candidate => [candidate.entityKey,candidate])).values()];
  const exactInIntent = exactDistinct.filter(candidate => matchesLookupIntent(candidate, detectedIntent));
  const fallbackInIntent = [...new Map(ftsFallbackMatches.map(candidate => [candidate.entityKey,candidate])).values()]
    .filter(candidate => matchesLookupIntent(candidate, detectedIntent));
  // Exact names outrank suggestions only inside the eligible domain.
  const usedExact = exactInIntent.length > 0;
  const pool = usedExact ? exactInIntent : fallbackInIntent;
  if (pool.length === 0) {
    return {
      status: 'not_found',
      normalizedQuery,
      detectedIntent,
      needsClarification: false,
    };
  }

  // Distinct identities inside one domain still require clarification.
  const candidates = pool;
  if (candidates.length === 1) return {
    status:'resolved',
    matchMode: usedExact ? detectedIntent && exactDistinct.length > candidates.length ? 'intent_filtered' : 'exact' : 'fts_fallback',
    detectedIntent,entity:candidates[0],needsClarification:false,
  };

  // Rule 4: Genuine ambiguity -> ask concise clarification listing only conflicting entity types
  return {
    status: 'ambiguous',
    detectedIntent,
    candidates,
    needsClarification: true,
    clarificationPromptRu: formatDisambiguationPrompt(candidates, 'ru'),
    clarificationPromptEn: formatDisambiguationPrompt(candidates, 'en'),
  };
}
