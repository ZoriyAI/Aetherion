import { z } from 'zod';

export const ALLOWED_LICENSES = ['CC-BY-4.0'] as const;
export const ALLOWED_DOCUMENTS = ['srd-2024', 'srd-5.2', 'srd-5.2.1'] as const;

export const WeaponMasteryEnum = z.enum([
  'cleave',
  'graze',
  'nick',
  'push',
  'sap',
  'slow',
  'topple',
  'vex',
]);

export const DamageTypeEnum = z.enum([
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
]);

export const RarityEnum = z.enum([
  'common',
  'uncommon',
  'rare',
  'very_rare',
  'legendary',
  'artifact',
  'varies',
]);

const SourceEvidenceShape = {
  sourcePage: z.number().int().positive().optional(),
  sourceUrl: z.string().regex(/^https:\/\//).optional(),
  sourcePdfSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  contentScope: z.string().min(1).optional(),
  additionalSourcePages: z.array(z.number().int().positive()).optional(),
  editorialNotes: z.string().optional(),
};

export const BaseSrdMetaSchema = z.object({
  ...SourceEvidenceShape,
  slug: z.string().min(1).regex(/^[a-z0-9-]+$/),
  nameEn: z.string().trim().min(1),
  sourceDocument: z.enum(ALLOWED_DOCUMENTS),
  license: z.enum(ALLOWED_LICENSES),
  srdVersion: z.enum(['5.2', '5.2.1']).default('5.2.1'),
  provenance: z.record(z.string(), z.unknown()).optional(),
}).passthrough();

export const WeaponSchema = BaseSrdMetaSchema.extend({
  kind: z.literal('weapon'),
  category: z.enum(['simple_melee', 'simple_ranged', 'martial_melee', 'martial_ranged']),
  damageDice: z.string().min(1),
  damageType: DamageTypeEnum,
  mastery: WeaponMasteryEnum,
  properties: z.array(z.string()),
  rangeNormalFt: z.number().int().nonnegative().nullable().default(null),
  rangeLongFt: z.number().int().nonnegative().nullable().default(null),
  versatileDice: z.string().nullable().default(null),
  weightLb: z.number().nonnegative().nullable(),
  costCp: z.number().int().nonnegative().nullable(),
});

export const ArmorSchema = BaseSrdMetaSchema.extend({
  kind: z.literal('armor'),
  category: z.enum(['light', 'medium', 'heavy', 'shield']),
  baseAc: z.number().int().nonnegative(),
  isBonusAc: z.boolean().default(false),
  addsDexMod: z.boolean().default(false),
  dexModCap: z.number().int().nonnegative().nullable().default(null),
  strMinimum: z.number().int().nonnegative().nullable().default(null),
  stealthDisadvantage: z.boolean().default(false),
  donTime: z.string().min(1).nullable(),
  doffTime: z.string().min(1).nullable(),
  weightLb: z.number().nonnegative().nullable(),
  costCp: z.number().int().nonnegative().nullable(),
});

export const GearSchema = BaseSrdMetaSchema.extend({
  kind: z.literal('gear'),
  category: z.enum(['adventuring_gear', 'tool', 'mount', 'container', 'consumable', 'trade_good']),
  weightLb: z.number().nonnegative().nullable(),
  costCp: z.number().int().nonnegative().nullable(),
  descriptionEn: z.string().min(1),
});

export const MagicItemSchema = BaseSrdMetaSchema.extend({
  kind: z.literal('magic_item'),
  category: z.string().min(1),
  rarity: RarityEnum,
  requiresAttunement: z.boolean().default(false),
  attunementNote: z.string().nullable().default(null),
  descriptionEn: z.string().min(1),
});

export const SpellSchema = BaseSrdMetaSchema.extend({
  kind: z.literal('spell'),
  level: z.number().int().min(0).max(9),
  school: z.enum(['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation']),
  castingTime: z.string().min(1),
  range: z.string().min(1),
  components: z.array(z.enum(['V', 'S', 'M'])).min(1),
  materialComponent: z.string().nullable().default(null),
  ritual: z.boolean().default(false),
  concentration: z.boolean().default(false),
  duration: z.string().min(1),
  classes: z.array(z.string().min(1)).min(1),
  descriptionEn: z.string().min(1),
  higherLevelEn: z.string().nullable().default(null),
});

export const MonsterSchema = BaseSrdMetaSchema.extend({
  kind: z.literal('monster'),
  size: z.enum(['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan']),
  sizeOptions: z.array(z.enum(['tiny','small','medium','large','huge','gargantuan'])).optional(),
  creatureType: z.string().min(1),
  environmentSource: z.string().min(1).optional(),
  proficiencyBonus: z.number().int().nonnegative().optional(),
  initiativeBonus: z.number().int().optional(),
  passivePerception: z.number().int().nonnegative().optional(),
  skills: z.record(z.string(), z.number().int()).optional(),
  creatureTags: z.array(z.string()).optional(),
  gear: z.array(z.string()).optional(),
  alignment: z.string().min(1),
  cr: z.number().nonnegative(),
  xp: z.number().int().nonnegative(),
  ac: z.number().int().positive(),
  hp: z.number().int().positive(),
  hitDice: z.string().min(1),
  speeds: z.record(z.string(), z.number().int().nonnegative()),
  abilities: z.object({
    str: z.number().int().min(1).max(30),
    dex: z.number().int().min(1).max(30),
    con: z.number().int().min(1).max(30),
    int: z.number().int().min(1).max(30),
    wis: z.number().int().min(1).max(30),
    cha: z.number().int().min(1).max(30),
  }),
  environments: z.array(z.string()).nullable().default(null),
  damageResistances: z.array(z.string()).default([]),
  damageImmunities: z.array(z.string()).default([]),
  conditionImmunities: z.array(z.string()).default([]),
  senses: z.array(z.string()).default([]),
  languages: z.array(z.string()).default([]),
  actions: z.array(z.object({ name: z.string(), desc: z.string() })).default([]),
  bonusActions: z.array(z.object({ name: z.string(), desc: z.string() })).default([]),
  reactions: z.array(z.object({ name: z.string(), desc: z.string() })).default([]),
});

export const TaxonomyEntrySchema = z.object({
  ...SourceEvidenceShape,
  sourceDocument: z.enum(ALLOWED_DOCUMENTS).optional(),
  srdVersion: z.enum(['5.2', '5.2.1']).optional(),
  kind: z.enum(['weapon_mastery', 'condition', 'damage_type']),
  slug: z.string().min(1),
  nameEn: z.string().min(1),
  summaryEn: z.string().min(1),
  license: z.enum(ALLOWED_LICENSES),
  provenance: z.record(z.string(), z.unknown()).optional(),
}).passthrough();

export const LocaleOverlaySchema = z.object({
  locale: z.enum(['ru-RU', 'en-US']),
  entries: z.record(z.string(), z.object({
    name: z.string().min(1),
    summary: z.string().optional(),
    aliases: z.array(z.string().min(1)).optional(),
    variants: z.array(z.string().min(1)).optional(),
  }).passthrough()),
});

export const CatalogManifestSchema = z.object({
  schemaVersion: z.literal(1),
  srdVersion: z.enum(['5.2', '5.2.1']),
  license: z.literal('CC-BY-4.0'),
  sourceMode: z.enum(['seed', 'open5e-v2', 'dnd5eapi-2024']),
  syncedAt: z.string().min(1),
  snapshotSha256: z.string().regex(/^[a-f0-9]{64}$/),
  counts: z.object({
    weapons: z.number().int().nonnegative(),
    armor: z.number().int().nonnegative(),
    gear: z.number().int().nonnegative(),
    magicItems: z.number().int().nonnegative(),
    spells: z.number().int().nonnegative(),
    monsters: z.number().int().nonnegative(),
    taxonomies: z.number().int().nonnegative(),
  }),
});

export type WeaponEntry = z.infer<typeof WeaponSchema>;
export type ArmorEntry = z.infer<typeof ArmorSchema>;
export type GearEntry = z.infer<typeof GearSchema>;
export type MagicItemEntry = z.infer<typeof MagicItemSchema>;
export type SpellEntry = z.infer<typeof SpellSchema>;
export type MonsterEntry = z.infer<typeof MonsterSchema>;
export type TaxonomyEntry = z.infer<typeof TaxonomyEntrySchema>;
export type SrdEntity = WeaponEntry | ArmorEntry | GearEntry | MagicItemEntry | SpellEntry | MonsterEntry | TaxonomyEntry;
export type CatalogManifest = z.infer<typeof CatalogManifestSchema>;

/** Stable content identity; sync metadata and source row order are not content. */
export function canonicalCatalogJson(payload: Record<string, unknown>): string {
  function normalize(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(normalize);
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, entry]) => [key, normalize(entry)]));
    }
    return value;
  }
  const ordered = Object.fromEntries(Object.entries(payload).map(([key, value]) => [key, Array.isArray(value)
    ? [...value].sort((a, b) => {
      const left = `${a.kind ?? ''}:${a.slug ?? ''}`;
      const right = `${b.kind ?? ''}:${b.slug ?? ''}`;
      return left < right ? -1 : left > right ? 1 : 0;
    }) : value]));
  return JSON.stringify(normalize(ordered));
}
