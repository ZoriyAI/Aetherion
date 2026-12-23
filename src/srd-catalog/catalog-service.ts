import Database from 'better-sqlite3';
import {reviewedMonster,excludedItems} from './book-corrections.ts';
import {assertCanonicalBooksIntegrity} from '../srd-adapter/books-integrity.ts';
import {NativeRepository} from '../srd-adapter/runtime-repository.ts';
import {verifyNativeIndex} from './native-index.ts';
import { createHash } from 'node:crypto';
import { WeaponSchema, ArmorSchema, GearSchema, MagicItemSchema, SpellSchema, MonsterSchema, TaxonomyEntrySchema, canonicalCatalogJson } from './schema.ts';
import type {
  WeaponEntry,
  ArmorEntry,
  GearEntry,
  MagicItemEntry,
  SpellEntry,
  MonsterEntry,
} from './schema.ts';

export type SupportedLocale = 'ru-RU' | 'en-US';
export type AnyItemEntry = WeaponEntry | ArmorEntry | GearEntry | MagicItemEntry;

export interface LocalizedItemResult<T extends AnyItemEntry = AnyItemEntry> {
  slug: string;
  kind: T['kind'];
  displayName: string;
  nameEn: string;
  nameRu: string;
  data: T;
}

export interface LocalizedSpellResult {
  slug: string;
  displayName: string;
  nameEn: string;
  nameRu: string;
  data: SpellEntry;
}

export interface LocalizedMonsterResult {
  slug: string;
  displayName: string;
  nameEn: string;
  nameRu: string;
  data: MonsterEntry;
}

/** User text is literal prefix terms, never an FTS expression or SQL fragment. */
function matchQuery(query: string | undefined): string | null {
  if (query === undefined || !query.trim()) return null;
  if (query.length > 512) throw new RangeError('Catalog query exceeds 512 characters');
  const terms = query.normalize('NFKC').match(/[\p{L}\p{N}]+/gu) ?? [];
  return terms.length ? terms.map((term) => `"${term}"*`).join(' AND ') : '""';
}
function boundedLimit(value: number | undefined, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || !Number.isInteger(value)) throw new RangeError('Catalog limit must be a finite integer');
  return Math.min(Math.max(value, 1), max);
}
function assertFinite(value: number | undefined, name: string): void {
  if (value !== undefined && (!Number.isFinite(value) || value < 0)) throw new RangeError(`${name} must be finite and nonnegative`);
}
function parseItem(json: string): AnyItemEntry {
  const entry = JSON.parse(json);
  switch (entry.kind) {
    case 'weapon': return WeaponSchema.parse(entry);
    case 'armor': return ArmorSchema.parse(entry);
    case 'gear': return GearSchema.parse(entry);
    case 'magic_item': return MagicItemSchema.parse(entry);
    default: throw new Error(`Invalid catalog item kind: ${entry.kind}`);
  }
}

export class SrdCatalogService {
  private readonly db: Database.Database;
  private nativeRepository?:NativeRepository;
  get repository():NativeRepository {
    return this.nativeRepository??=new NativeRepository(this.db);
  }

  constructor(sqlitePath: string) {
    this.db = new Database(sqlitePath, { readonly: true, fileMustExist: true });
    this.db.pragma('query_only = ON');
  }

  hasNativeIndex(): boolean {
    return !!this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='srd_native'").get();
  }

  hasBilingualIndex(): boolean {
    return !!this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='unified_meta'").get();
  }

  close(): void {
    this.db.close();
  }

  assertCatalogIntegrity(): { license: string; srdVersion: string; snapshotSha256: string } {
    const check = this.db.pragma('quick_check', { simple: true });
    if (check !== 'ok') throw new Error(`Catalog SQLite integrity check failed: ${check}`);
    const rows = this.db.prepare('SELECT key, value FROM sync_meta').all() as Array<{ key: string; value: string }>;
    const meta = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    if (meta.license !== 'CC-BY-4.0') throw new Error(`Invalid catalog license: ${meta.license ?? 'missing'}`);
    if (!['5.2', '5.2.1'].includes(meta.srdVersion ?? '')) throw new Error('Invalid or missing catalog SRD version');
    if (!meta.snapshotSha256 || !/^[a-f0-9]{64}$/.test(meta.snapshotSha256)) throw new Error('Catalog snapshotSha256 is missing or malformed');
    if (meta.schemaVersion !== undefined && meta.schemaVersion !== '1') throw new Error('Unsupported catalog schema version');
    const payload: Record<string, any[]> = { weapons: [], armor: [], gear: [], magicItems: [], spells: [], monsters: [], taxonomies: [] };
    const itemKeys = { weapon: 'weapons', armor: 'armor', gear: 'gear', magic_item: 'magicItems' } as const;
    // FTS5 cannot use a B-tree for equality on these identity columns.
    // Scan once and validate every active entry. Older snapshots may retain
    // inactive aliases. A duplicate is invalid even if both names match.
    type IndexRow = {entity_type:string;slug:string;name_en:string;name_ru:string|null};
    const names = new Map<string, IndexRow | null>();
    const indexRows = this.db.prepare('SELECT entity_type, slug, name_en, name_ru FROM catalog_fts').iterate() as Iterable<IndexRow>;
    for (const row of indexRows) {
      const key = JSON.stringify([row.entity_type, row.slug]);
      names.set(key, names.has(key) ? null : row);
    }
    for (const table of ['items', 'spells', 'monsters'] as const) {
      const entries = this.db.prepare(`SELECT * FROM ${table} WHERE active = 1 ORDER BY rowid`).all() as Array<Record<string, any>>;
      for (const row of entries) {
        const entry = table === 'items' ? parseItem(row.payload_json) : table === 'spells' ? SpellSchema.parse(JSON.parse(row.payload_json)) : MonsterSchema.parse(JSON.parse(row.payload_json));
        if (entry.slug !== row.slug || entry.nameEn !== row.name_en || entry.license !== row.license || entry.sourceDocument !== row.source_document || entry.srdVersion !== meta.srdVersion) throw new Error(`Catalog row/payload identity mismatch: ${table}:${row.slug}`);
        if (table === 'items' && entry.kind !== row.kind) throw new Error(`Catalog item kind mismatch: ${row.slug}`);
        const projection: Record<string, unknown> = table === 'items' ? {
          category: entry.category,
          rarity: entry.kind === 'magic_item' ? entry.rarity : null,
          mastery: entry.kind === 'weapon' ? entry.mastery : null,
          cost_cp: entry.kind === 'magic_item' ? null : entry.costCp,
          weight_lb: entry.kind === 'magic_item' ? null : entry.weightLb,
          requires_attunement: entry.kind === 'magic_item' && entry.requiresAttunement ? 1 : 0,
        } : table === 'spells' ? {
          level: entry.level, school: entry.school, ritual: entry.ritual ? 1 : 0,
          concentration: entry.concentration ? 1 : 0, classes_csv: `,${(entry as SpellEntry).classes.join(',')},`,
        } : {
          cr: entry.cr, xp: entry.xp, size: entry.size, creature_type: entry.creatureType,
          environments_csv: (entry as MonsterEntry).environments === null ? null : `,${(entry as MonsterEntry).environments!.join(',')},`,
          ac: entry.ac, hp: entry.hp,
        };
        for (const [column, value] of Object.entries(projection)) {
          if (row[column] !== value) throw new Error(`Catalog row/payload projection mismatch: ${table}:${row.slug}:${column}`);
        }
        const indexed = names.get(JSON.stringify([entry.kind, entry.slug]));
        if (!indexed || indexed.name_en !== row.name_en || indexed.name_ru !== row.name_ru) throw new Error(`Catalog FTS identity mismatch: ${entry.kind}:${entry.slug}`);
        const key = table === 'items' ? itemKeys[entry.kind as keyof typeof itemKeys] : table;
        payload[key].push(entry);
      }
    }
    for (const row of this.db.prepare('SELECT * FROM taxonomies WHERE active = 1 ORDER BY rowid').all() as Array<Record<string, any>>) {
      const entry = TaxonomyEntrySchema.parse(row.payload_json ? JSON.parse(row.payload_json) : {kind:row.kind,slug:row.slug,nameEn:row.name_en,summaryEn:row.summary_en,license:row.license});
      if (entry.slug !== row.slug || entry.kind !== row.kind || entry.license !== row.license || entry.nameEn !== row.name_en || entry.summaryEn !== row.summary_en) throw new Error(`Catalog taxonomy identity mismatch: ${row.slug}`);
      payload.taxonomies.push(entry);
    }
    const digest = createHash('sha256').update(canonicalCatalogJson(payload)).digest('hex');
    // Older supplied bundles use insertion-order JSON; retain their readable contract.
    const legacyDigest = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    if (meta.snapshotSha256 !== digest && !(meta.schemaVersion === undefined && meta.snapshotSha256 === legacyDigest)) throw new Error('Catalog snapshot content digest mismatch');
    if (meta.bookSourceSha256 && assertCanonicalBooksIntegrity(this.db).sourceSha256!==meta.bookSourceSha256) throw new Error('Book source digest mismatch');
    if (meta.nativeSha256 || this.hasNativeIndex()) verifyNativeIndex(this.db,meta.nativeSha256,Object.values(payload).flat().length);
    return { license: meta.license, srdVersion: meta.srdVersion, snapshotSha256: meta.snapshotSha256 };
  }

  getItemBySlug(slug: string, locale: SupportedLocale = 'ru-RU'): LocalizedItemResult | null {
    if(excludedItems.has(slug))return null;
    const row = this.db
      .prepare('SELECT slug, kind, name_en, name_ru, payload_json FROM items WHERE slug = ? AND active = 1')
      .get(slug) as { slug: string; kind: AnyItemEntry['kind']; name_en: string; name_ru: string; payload_json: string } | undefined;
    if (!row) return null;
    return {
      slug: row.slug,
      kind: row.kind,
      displayName: locale === 'ru-RU' ? row.name_ru : row.name_en,
      nameEn: row.name_en,
      nameRu: row.name_ru,
      data: parseItem(row.payload_json),
    };
  }

  searchItems(filters: {
    query?: string;
    kind?: AnyItemEntry['kind'];
    category?: string;
    rarity?: string;
    mastery?: string;
    maxCostCp?: number;
    locale?: SupportedLocale;
    limit?: number;
  } = {}): LocalizedItemResult[] {
    const locale = filters.locale ?? 'ru-RU';
    const limit = boundedLimit(filters.limit, 25, 100);
    const clauses: string[] = ['active = 1'];
    const params: unknown[] = [];

    clauses.push(`i.slug NOT IN (${[...excludedItems].map(()=>'?').join(',')})`);
    params.push(...excludedItems);
    if (filters.kind) { clauses.push('i.kind = ?'); params.push(filters.kind); }
    if (filters.category) { clauses.push('i.category = ?'); params.push(filters.category); }
    if (filters.rarity) { clauses.push('i.rarity = ?'); params.push(filters.rarity); }
    if (filters.mastery) { clauses.push('i.mastery = ?'); params.push(filters.mastery); }
    if (typeof filters.maxCostCp === 'number') {
      clauses.push('(i.cost_cp IS NOT NULL AND i.cost_cp <= ?)');
      params.push(filters.maxCostCp);
    }

    assertFinite(filters.maxCostCp, 'maxCostCp');
    let sql: string;
    const query = matchQuery(filters.query);
    if (query !== null) {
      clauses.push('EXISTS (SELECT 1 FROM catalog_fts WHERE catalog_fts MATCH ? AND catalog_fts.slug = i.slug AND catalog_fts.entity_type = i.kind)');
      params.push(query);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    sql = `SELECT i.slug, i.kind, i.name_en, i.name_ru, i.payload_json FROM items i ${where} ORDER BY i.cost_cp IS NULL ASC, i.cost_cp ASC, i.name_en ASC LIMIT ?`;
    params.push(limit);

    const rows = this.db.prepare(sql).all(...params) as Array<{
      slug: string; kind: AnyItemEntry['kind']; name_en: string; name_ru: string; payload_json: string;
    }>;

    return rows.map((row) => ({
      slug: row.slug,
      kind: row.kind,
      displayName: locale === 'ru-RU' ? row.name_ru : row.name_en,
      nameEn: row.name_en,
      nameRu: row.name_ru,
      data: parseItem(row.payload_json),
    }));
  }

  getSpellBySlug(slug: string, locale: SupportedLocale = 'ru-RU'): LocalizedSpellResult | null {
    const row = this.db
      .prepare('SELECT slug, name_en, name_ru, payload_json FROM spells WHERE slug = ? AND active = 1')
      .get(slug) as { slug: string; name_en: string; name_ru: string; payload_json: string } | undefined;
    if (!row) return null;
    return {
      slug: row.slug,
      displayName: locale === 'ru-RU' ? row.name_ru : row.name_en,
      nameEn: row.name_en,
      nameRu: row.name_ru,
      data: SpellSchema.parse(JSON.parse(row.payload_json)),
    };
  }

  listSpells(filters: {
    query?: string;
    level?: number;
    classId?: string;
    ritual?: boolean;
    concentration?: boolean;
    locale?: SupportedLocale;
    limit?: number;
  } = {}): LocalizedSpellResult[] {
    const locale = filters.locale ?? 'ru-RU';
    const limit = boundedLimit(filters.limit, 50, 200);
    const clauses: string[] = ['active = 1'];
    const params: unknown[] = [];

    const query = matchQuery(filters.query);
    if (query !== null) { clauses.push("slug IN (SELECT slug FROM catalog_fts WHERE catalog_fts MATCH ? AND entity_type = 'spell')"); params.push(query); }
    assertFinite(filters.level, 'level');
    if (typeof filters.level === 'number') { clauses.push('level = ?'); params.push(filters.level); }
    if (typeof filters.ritual === 'boolean') { clauses.push('ritual = ?'); params.push(filters.ritual ? 1 : 0); }
    if (typeof filters.concentration === 'boolean') { clauses.push('concentration = ?'); params.push(filters.concentration ? 1 : 0); }
    if (filters.classId) { clauses.push('INSTR(LOWER(classes_csv), ?) > 0'); params.push(`,${filters.classId.toLowerCase()},`); }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT slug, name_en, name_ru, payload_json FROM spells ${where} ORDER BY level ASC, name_en ASC LIMIT ?`)
      .all(...params, limit) as Array<{ slug: string; name_en: string; name_ru: string; payload_json: string }>;

    return rows.map((row) => ({
      slug: row.slug,
      displayName: locale === 'ru-RU' ? row.name_ru : row.name_en,
      nameEn: row.name_en,
      nameRu: row.name_ru,
      data: SpellSchema.parse(JSON.parse(row.payload_json)),
    }));
  }

  private monsterWithEnvironment(row: {slug: string; payload_json: string}): MonsterEntry {
    const monster = reviewedMonster(MonsterSchema.parse(JSON.parse(row.payload_json)));
    if (!this.hasBilingualIndex()) return monster;
    const meta = this.db.prepare("SELECT environments_csv FROM entities WHERE entity_key=? AND active=1")
      .get('monster:'+row.slug) as {environments_csv: string | null} | undefined;
    return meta?.environments_csv ? {...monster, environments: meta.environments_csv.split(',').filter(Boolean)} : monster;
  }

  getMonsterBySlug(slug: string, locale: SupportedLocale = 'ru-RU'): LocalizedMonsterResult | null {
    const row = this.db
      .prepare('SELECT slug, name_en, name_ru, payload_json FROM monsters WHERE slug = ? AND active = 1')
      .get(slug) as { slug: string; name_en: string; name_ru: string; payload_json: string } | undefined;
    if (!row) return null;
    return {
      slug: row.slug,
      displayName: locale === 'ru-RU' ? row.name_ru : row.name_en,
      nameEn: row.name_en,
      nameRu: row.name_ru,
      data: this.monsterWithEnvironment(row),
    };
  }

  findMonsters(filters: {
    query?: string;
    minCr?: number;
    maxCr?: number;
    environment?: string;
    creatureType?: string;
    locale?: SupportedLocale;
    limit?: number;
  } = {}): LocalizedMonsterResult[] {
    const locale = filters.locale ?? 'ru-RU';
    const limit = boundedLimit(filters.limit, 25, 100);
    const clauses: string[] = ['active = 1'];
    const params: unknown[] = [];

    const query = matchQuery(filters.query);
    if (query !== null) { clauses.push("slug IN (SELECT slug FROM catalog_fts WHERE catalog_fts MATCH ? AND entity_type = 'monster')"); params.push(query); }
    assertFinite(filters.minCr, 'minCr');
    assertFinite(filters.maxCr, 'maxCr');
    if (typeof filters.minCr === 'number') { clauses.push('cr >= ?'); params.push(filters.minCr); }
    if (typeof filters.maxCr === 'number') { clauses.push('cr <= ?'); params.push(filters.maxCr); }
    if (filters.creatureType) { clauses.push('LOWER(creature_type) = ?'); params.push(filters.creatureType.toLowerCase()); }
    if (filters.environment) {
      const environment = filters.environment.trim().toLowerCase();
      if (!/^[a-z]+$/.test(environment)) return [];
      const source = this.hasBilingualIndex()
        ? "COALESCE((SELECT e.environments_csv FROM entities e WHERE e.entity_key='monster:'||monsters.slug AND e.active=1),monsters.environments_csv)"
        : 'monsters.environments_csv';
      clauses.push(`INSTR(LOWER(${source}), ?) > 0`);
      params.push(`,${environment},`);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT slug, name_en, name_ru, payload_json FROM monsters ${where} ORDER BY cr ASC, name_en ASC LIMIT ?`)
      .all(...params, limit) as Array<{ slug: string; name_en: string; name_ru: string; payload_json: string }>;

    return rows.map((row) => ({
      slug: row.slug,
      displayName: locale === 'ru-RU' ? row.name_ru : row.name_en,
      nameEn: row.name_en,
      nameRu: row.name_ru,
      data: this.monsterWithEnvironment(row),
    }));
  }

  getTaxonomy(kind: 'weapon_mastery' | 'condition' | 'damage_type', locale: SupportedLocale = 'ru-RU') {
    const rows = this.db
      .prepare('SELECT slug, name_en, name_ru, summary_en, summary_ru FROM taxonomies WHERE kind = ? AND active = 1 ORDER BY slug ASC')
      .all(kind) as Array<{ slug: string; name_en: string; name_ru: string; summary_en: string; summary_ru: string }>;
    return rows.map((r) => ({
      slug: r.slug,
      displayName: locale === 'ru-RU' ? r.name_ru : r.name_en,
      summary: locale === 'ru-RU' ? r.summary_ru : r.summary_en,
      nameEn: r.name_en,
      nameRu: r.name_ru,
    }));
  }
}
