import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { UnifiedEntitySchema, DomainEnum, canonicalUnifiedJson, type UnifiedEntity } from './schema.ts';
import { isValidCategory, isValidSubcategory, isValidBiome, looksUntranslatedEnglish, detectRuTerminologyDrift } from './taxonomy-engine.ts';

export type Locale = 'ru-RU' | 'en-US';

export interface UnifiedLookupResult {
  entityKey: string;
  domain: string;
  slug: string;
  displayName: string;
  displayDescription: string;
  nameEn: string;
  nameRu: string;
  category: string;
  subcategory: string;
  tags: string[];
  costCp: number | null;
  weightLb: number | null;
  cr: number | null;
  rarity: string | null;
  environments: string[];
  mechanics: Record<string, unknown>;
  provenance: Record<string, unknown>;
  descEn: string;
  descRu: string;
  license: UnifiedEntity['license'];
  rulesetTier: UnifiedEntity['rulesetTier'];
}

function literalMatch(query: string | undefined): string | null {
  if (query === undefined || !query.trim()) return null;
  if (query.length > 512) throw new RangeError('Unified catalog query exceeds 512 characters');
  const terms = query.normalize('NFKC').match(/[\p{L}\p{N}]+/gu) ?? [];
  return terms.length ? terms.map((term) => `"${term}"*`).join(' AND ') : '""';
}
function entityFromRow(row: Record<string, unknown>): UnifiedEntity {
  return UnifiedEntitySchema.parse({entityKey:row.entity_key,domain:row.domain,slug:row.slug,nameEn:row.name_en,nameRu:row.name_ru,descEn:row.desc_en,descRu:row.desc_ru,category:row.category,subcategory:row.subcategory,tags:JSON.parse(String(row.tags_json)),costCp:row.cost_cp,weightLb:row.weight_lb,cr:row.cr,rarity:row.rarity,environments:String(row.environments_csv ?? '').split(',').filter(Boolean),license:row.license,rulesetTier:row.ruleset_tier,mechanics:JSON.parse(String(row.mechanics_json)),provenance:JSON.parse(String(row.provenance_json))});
}

export class UnifiedSrdCatalogService {
  private readonly db: Database.Database;

  constructor(sqlitePath: string) {
    this.db = new Database(sqlitePath, { readonly: true, fileMustExist: true });
    this.db.pragma('query_only = ON');
  }

  close(): void {
    this.db.close();
  }

  private mapRow(row: Record<string, unknown>, locale: Locale): UnifiedLookupResult {
    const entity = entityFromRow(row);
    return {
      ...entity,
      displayName: locale === 'ru-RU' && entity.nameRu.trim() ? entity.nameRu : entity.nameEn,
      displayDescription: locale === 'ru-RU' && entity.descRu.trim() ? entity.descRu : entity.descEn,
    };
  }

  assertCatalogIntegrity(): { license: string; snapshotSha256: string; entityCount: number } {
    if (this.db.pragma('quick_check', {simple:true}) !== 'ok') throw new Error('Unified catalog SQLite integrity failed');
    const meta = Object.fromEntries((this.db.prepare('SELECT key,value FROM unified_meta').all() as Array<{key:string;value:string}>).map(row => [row.key,row.value]));
    if (meta.license !== 'CC-BY-4.0') throw new Error('Invalid unified catalog license');
    if (!/^[a-f0-9]{64}$/.test(meta.snapshotSha256 ?? '')) throw new Error('Invalid unified catalog snapshot hash');
    const rows = this.db.prepare('SELECT * FROM entities WHERE active=1 ORDER BY entity_key').all() as Record<string, unknown>[];
    const entities = rows.map(entityFromRow);
    const digest = createHash('sha256').update(canonicalUnifiedJson(entities)).digest('hex');
    if (digest !== meta.snapshotSha256) throw new Error('Unified catalog snapshot digest mismatch');
    // Compare the bilingual projection in one FTS pass, detecting duplicates
    // independently of missing keys and preserving the active-only contract.
    const active = new Map(entities.map(entity => [entity.entityKey, entity]));
    const seen = new Set<string>();
    const indexed = this.db.prepare('SELECT entity_key, domain, category, name_en, name_ru, desc_en, desc_ru, tags FROM entities_fts').iterate() as Iterable<Record<string,unknown>>;
    for (const row of indexed) {
      const key = row.entity_key;
      if (typeof key !== 'string') throw new Error('Unified FTS identity mismatch: invalid key');
      const entity = active.get(key);
      if (!entity) continue;
      if (seen.has(key) || row.domain !== entity.domain || row.category !== entity.category ||
          row.name_en !== entity.nameEn || row.name_ru !== entity.nameRu ||
          row.desc_ru !== entity.descRu || row.desc_en !== entity.descEn || row.tags !== entity.tags.join(' ')) {
        throw new Error(`Unified FTS identity mismatch: ${key}`);
      }
      seen.add(key);
    }
    for (const key of active.keys()) {
      if (!seen.has(key)) throw new Error(`Unified FTS identity mismatch: ${key}`);
    }
    return {license:meta.license,snapshotSha256:meta.snapshotSha256,entityCount:entities.length};
  }

  getByKey(entityKey: string, locale: Locale = 'ru-RU'): UnifiedLookupResult | null {
    const row = this.db.prepare('SELECT * FROM entities WHERE entity_key = ? AND active=1').get(entityKey) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row, locale) : null;
  }

  search(filters: {
    query?: string;
    domain?: string;
    category?: string;
    subcategory?: string;
    tag?: string;
    tags?: string[];
    maxCostCp?: number;
    minCr?: number;
    maxCr?: number;
    environment?: string;
    locale?: Locale;
    limit?: number;
  } = {}): UnifiedLookupResult[] {
    const locale = filters.locale ?? 'ru-RU';
    if (filters.limit !== undefined && (!Number.isInteger(filters.limit) || !Number.isFinite(filters.limit))) throw new RangeError('Unified catalog limit must be finite integer');
    const limit = Math.min(Math.max(filters.limit ?? 30, 1), 100);
    if (filters.domain !== undefined) DomainEnum.parse(filters.domain);
    if (filters.domain && filters.category && !isValidCategory(filters.domain as UnifiedEntity['domain'], filters.category) && filters.category !== 'uncategorized') throw new Error('Invalid category for domain');
    if (filters.domain && filters.category && filters.subcategory && !isValidSubcategory(filters.domain as UnifiedEntity['domain'],filters.category,filters.subcategory)) throw new Error('Invalid subcategory for domain/category');
    if (filters.environment && !isValidBiome(filters.environment)) throw new Error('Invalid biome');
    for (const value of [filters.maxCostCp,filters.minCr,filters.maxCr]) if (value !== undefined && (!Number.isFinite(value) || value < 0)) throw new RangeError('Unified numeric filters must be finite and nonnegative');
    const clauses: string[] = ['active=1'];
    const params: unknown[] = [];

    if (filters.domain) { clauses.push('domain = ?'); params.push(filters.domain); }
    if (filters.category) { clauses.push('category = ?'); params.push(filters.category); }
    if (filters.subcategory) { clauses.push('subcategory = ?'); params.push(filters.subcategory); }
    for (const tag of [...new Set([...(filters.tags ?? []), ...(filters.tag ? [filters.tag] : [])])]) { clauses.push('EXISTS (SELECT 1 FROM json_each(entities.tags_json) WHERE value=?)'); params.push(tag); }
    if (typeof filters.maxCostCp === 'number') { clauses.push('cost_cp IS NOT NULL AND cost_cp <= ?'); params.push(filters.maxCostCp); }
    if (typeof filters.minCr === 'number') { clauses.push('cr IS NOT NULL AND cr >= ?'); params.push(filters.minCr); }
    if (typeof filters.maxCr === 'number') { clauses.push('cr IS NOT NULL AND cr <= ?'); params.push(filters.maxCr); }
    if (filters.environment) { clauses.push('INSTR(environments_csv, ?) > 0'); params.push(`,${filters.environment},`); }
    const query = literalMatch(filters.query);
    if (query !== null) { clauses.push('entity_key IN (SELECT entity_key FROM entities_fts WHERE entities_fts MATCH ?)'); params.push(query); }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.prepare(`SELECT * FROM entities ${where} ORDER BY domain ASC, cr IS NULL ASC, cr ASC, cost_cp IS NULL ASC, cost_cp ASC, name_en ASC LIMIT ?`).all(...params, limit) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r, locale));
  }

  getCompletenessReport() {
    const total = (this.db.prepare('SELECT COUNT(*) AS c FROM entities WHERE active=1').get() as { c: number }).c;
    const gaps = this.db.prepare('SELECT worker_role, gap_code, COUNT(*) AS c FROM quality_gaps WHERE active=1 GROUP BY worker_role, gap_code ORDER BY worker_role, gap_code').all() as Array<{ worker_role: string; gap_code: string; c: number }>;
    const totalGaps = gaps.reduce((s, g) => s + g.c, 0);
    const entities = (this.db.prepare('SELECT * FROM entities WHERE active=1').all() as Record<string,unknown>[]).map(entityFromRow);
    const unreadyEntities = entities.filter(entity => !entity.nameRu.trim() || looksUntranslatedEnglish(entity.nameRu,entity.nameEn) || entity.descEn.trim().length < 12 || entity.descRu.trim().length < 12 || looksUntranslatedEnglish(entity.descRu,entity.descEn) || detectRuTerminologyDrift(`${entity.nameRu} ${entity.descRu}`).length > 0 || !isValidCategory(entity.domain,entity.category) || (entity.domain === 'monster' && entity.environments.length === 0)).length;
    const meta = Object.fromEntries((this.db.prepare('SELECT key,value FROM unified_meta').all() as Array<{key:string;value:string}>).map(row => [row.key,row.value]));
    return { totalEntities: total, totalGaps, bilingualReady: total > 0 && totalGaps === 0 && unreadyEntities === 0, unreadyEntities, coverageScope: meta.coverageScope ?? null, completeSrdCoverageVerified: meta.completeSrdCoverageVerified === undefined ? null : meta.completeSrdCoverageVerified === 'true', gaps };
  }
}
