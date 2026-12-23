import { z } from 'zod';
import { canonicalCatalogJson } from '../srd-catalog/schema.ts';
import { isValidCategory, isValidSubcategory, isValidBiome } from './taxonomy-engine.ts';

export const ALLOWED_LICENSES = ['CC-BY-4.0'] as const;
export const ALLOWED_SOURCES = [
  'errata-2025',
  'wotc-srd-5.2.1',
  'foundry-srd-5.2.1',
  'open5e-v2',
  'dnd5eapi-2024',
  'srd-5.2.1-md',
  'local-ru-glossary',
] as const;

export const SOURCE_PRIORITY: Record<(typeof ALLOWED_SOURCES)[number], number> = {
  'errata-2025': 100,
  'wotc-srd-5.2.1': 90,
  'foundry-srd-5.2.1': 80,
  'open5e-v2': 60,
  'dnd5eapi-2024': 40,
  'srd-5.2.1-md': 20,
  'local-ru-glossary': 10,
};

export const DomainEnum = z.enum([
  'weapon',
  'armor',
  'gear',
  'magic_item',
  'spell',
  'monster',
  'rule_taxonomy',
  'bastion_facility',
  'hazard',
]);

export const IncomingRecordSchema = z.object({
  sourceId: z.string().min(1),
  sourceDocument: z.string().min(1),
  license: z.string().min(1),
  domain: DomainEnum,
  slug: z.string().min(1),
  nameEn: z.string().optional(),
  nameRu: z.string().optional(),
  descEn: z.string().optional(),
  descRu: z.string().optional(),
  category: z.string().optional(),
  subcategory: z.string().optional(),
  tags: z.array(z.string()).optional(),
  costCp: z.number().int().nonnegative().nullable().optional(),
  weightLb: z.number().nonnegative().nullable().optional(),
  cr: z.number().nonnegative().nullable().optional(),
  rarity: z.string().nullable().optional(),
  environments: z.array(z.string()).optional(),
  mechanics: z.record(z.string(), z.unknown()).default({}),
  provenance: z.record(z.string(), z.unknown()).optional(),
  rulesetTier: z.enum(['RAW_SRD_5_2','RAW_SRD_5_2_1','ERRATA_2025','DMG_2024_OPTIONAL']).optional(),
}).passthrough();

export const UnifiedEntitySchema = z.object({
  entityKey: z.string().regex(/^[a-z_]+:[a-z0-9-]+$/),
  domain: DomainEnum,
  slug: z.string().regex(/^[a-z0-9-]+$/),
  nameEn: z.string().min(1),
  nameRu: z.string(),
  descEn: z.string(),
  descRu: z.string(),
  category: z.string().min(1),
  subcategory: z.string().default('general'),
  tags: z.array(z.string()),
  costCp: z.number().int().nonnegative().nullable(),
  weightLb: z.number().nonnegative().nullable(),
  cr: z.number().nonnegative().nullable(),
  rarity: z.string().nullable(),
  environments: z.array(z.string()),
  license: z.enum(ALLOWED_LICENSES),
  rulesetTier: z.enum(['RAW_SRD_5_2', 'RAW_SRD_5_2_1', 'ERRATA_2025', 'DMG_2024_OPTIONAL']).default('RAW_SRD_5_2_1'),
  mechanics: z.record(z.string(), z.unknown()),
  provenance: z.record(z.string(), z.unknown()),
}).passthrough().superRefine((entry, ctx) => {
  if (entry.entityKey !== `${entry.domain}:${entry.slug}`) ctx.addIssue({code:'custom',path:['entityKey'],message:'Entity key must match domain and slug'});
  if (entry.category !== 'uncategorized' && !isValidCategory(entry.domain, entry.category)) ctx.addIssue({code:'custom',path:['category'],message:'Invalid category for domain'});
  if (!isValidSubcategory(entry.domain, entry.category, entry.subcategory)) ctx.addIssue({code:'custom',path:['subcategory'],message:'Invalid subcategory for domain/category'});
  for (const environment of entry.environments) if (!isValidBiome(environment)) ctx.addIssue({code:'custom',path:['environments'],message:`Invalid biome: ${environment}`});
});

export const AssistantPatchItemSchema = z.object({
  entityKey: z.string().regex(/^[a-z_]+:[a-z0-9-]+$/),
  entityFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  nameRu: z.string().min(1).optional(),
  descRu: z.string().min(12).optional(),
  descEn: z.string().min(12).optional(),
  category: z.string().min(1).optional(),
  subcategory: z.string().min(1).optional(),
  tags: z.array(z.string()).optional(),
  environments: z.array(z.string().refine(isValidBiome, 'Invalid biome')).optional(),
}).strict();

export const AssistantPatchBatchSchema = z.object({
  batchId: z.string().min(1),
  author: z.string().min(1).optional(),
  source: z.string().min(1).optional(),
  snapshotFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  workerRole: z.enum(['translator_ru', 'categorizer', 'rules_enricher']),
  licenseConfirmation: z.literal('CC-BY-4.0'),
  patches: z.array(AssistantPatchItemSchema).min(1),
}).strict();

export type IncomingRecord = z.infer<typeof IncomingRecordSchema>;
export type UnifiedEntity = z.infer<typeof UnifiedEntitySchema>;
export type AssistantPatchBatch = z.infer<typeof AssistantPatchBatchSchema>;

/** Provider identity and edition must agree; a license label alone is insufficient. */
export function isAllowedSourceDocument(sourceId: string, sourceDocument: string): boolean {
  const documents: Record<string, readonly string[]> = {
    'wotc-srd-5.2.1': ['srd-5.2.1'],
    'errata-2025': ['errata-2025'],
    'foundry-srd-5.2.1': ['srd-5.2.1'],
    'open5e-v2': ['srd-2024', 'srd-5.2'],
    'dnd5eapi-2024': ['srd-2024', 'srd-5.2', 'srd-5.2.1'],
    'srd-5.2.1-md': ['srd-5.2.1'],
    'local-ru-glossary': ['srd-2024', 'srd-5.2', 'srd-5.2.1'],
  };
  return Object.hasOwn(documents, sourceId) && documents[sourceId].includes(sourceDocument);
}

export function canonicalUnifiedJson(entities: unknown[]): string {
  return canonicalCatalogJson({entities: [...entities].sort((a, b) => {
    const left = String((a as {entityKey?:unknown}).entityKey ?? '');
    const right = String((b as {entityKey?:unknown}).entityKey ?? '');
    return left < right ? -1 : left > right ? 1 : 0;
  })});
}
