#!/usr/bin/env node
/** SRD import: fetch a complete licensed snapshot, verify locally, then publish it.
 * --mode=diff compares that snapshot locally; Open5e does not expose a delta API.
 * Retained version directories and soft retirement preserve every previous record.
 */
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {upsertCanonicalBooks} from './import-canonical-books-json.mjs';
import {assertCanonicalBooksIntegrity} from '../src/srd-adapter/books-integrity.ts';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import {reviewedLibrary,packBase} from './srd-reviewed-pack.mjs';
import {reviewedSpells} from './srd-reviewed-fields.mjs';
import {compileNative,writeNativeIndex} from './srd-native-projection.mjs';
import {buildBilingualIndex, localeLookup,fillReviewedArmorTimings} from './srd-unified-projection.mjs';
import {SrdCatalogService} from '../src/srd-catalog/catalog-service.ts';
import {UnifiedSrdCatalogService} from '../src/srd-unified/catalog-service.ts';
import {
  ALLOWED_DOCUMENTS, WeaponSchema, ArmorSchema, GearSchema, MagicItemSchema,
  SpellSchema, MonsterSchema, TaxonomyEntrySchema, CatalogManifestSchema,
  LocaleOverlaySchema, canonicalCatalogJson,
} from '../src/srd-catalog/schema.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DB_NAME = 'aetherion-srd-2024.sqlite';
const SCHEMAS = { weapons: WeaponSchema, armor: ArmorSchema, gear: GearSchema,
  magicItems: MagicItemSchema, spells: SpellSchema, monsters: MonsterSchema, taxonomies: TaxonomyEntrySchema };
const SEED_FILES = { weapons: 'weapons', armor: 'armor', gear: 'gear', magicItems: 'magic-items', spells: 'spells', monsters: 'monsters', taxonomies: 'taxonomies' };
const hash = (value) => crypto.createHash('sha256').update(canonicalCatalogJson(value)).digest('hex');
const loadJson = (filename) => JSON.parse(fs.readFileSync(filename, 'utf8'));
const writeJson = (filename, value) => fs.writeFileSync(filename, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });

/** Numbers are already copper; strings must explicitly declare a denomination.
 * Unknown is null. Fractional copper and unsafe integer values are rejected.
 */
export function parseCostToCp(rawCost) {
  if (rawCost === null || rawCost === undefined || rawCost === '') return null;
  if (typeof rawCost === 'number') {
    if (!Number.isSafeInteger(rawCost) || rawCost < 0) throw new Error(`Invalid copper price: ${rawCost}`);
    return rawCost;
  }
  if (typeof rawCost !== 'string') throw new Error('Price must be a denominated string or integer copper');
  const match = rawCost.trim().toLowerCase().match(/^(\d+)(?:\.(\d+))?\s*(cp|sp|ep|gp|pp)$/);
  if (!match) throw new Error(`Invalid denominated price: ${rawCost}`);
  const scale = 10n ** BigInt(match[2]?.length ?? 0);
  const numerator = BigInt(match[1] + (match[2] ?? '')) * { cp: 1n, sp: 10n, ep: 50n, gp: 100n, pp: 1000n }[match[3]];
  if (numerator % scale !== 0n || numerator / scale > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`Price cannot be represented as safe integer copper: ${rawCost}`);
  return Number(numerator / scale);
}

const documentKey = (record) => record?.sourceDocument ?? (typeof record?.document === 'string' ? record.document : record?.document?.key);
const licenseKey = (value) => typeof value === 'string' ? value : value?.key;
const isCcBy = (value) => ['CC-BY-4.0', 'cc-by-40'].includes(licenseKey(value));

/** Canonical records declare their license. Remote records require separately
 * fetched document details; a document summary alone is never license evidence.
 */
export function enforceLicenseGate(records, documents = {}) {
  const accepted = [], rejected = [];
  for (const record of records) {
    const hasDocumentContext = documents instanceof Map ? documents.size > 0 : Object.keys(documents).length > 0;
    const doc = hasDocumentContext ? (typeof record?.document === 'string' ? record.document : record?.document?.key) : documentKey(record);
    const detail = documents instanceof Map ? documents.get(doc) : documents[doc];
    const licenses = detail?.licenses;
    const canonical = !hasDocumentContext && record?.sourceDocument !== undefined;
    const permitted = ALLOWED_DOCUMENTS.includes(doc) && (canonical
      ? record.license === 'CC-BY-4.0'
      : detail?.key === doc && Array.isArray(licenses) && licenses.length > 0 && licenses.every(isCcBy));
    if (permitted) accepted.push(record);
    else rejected.push({ slug: record?.slug ?? record?.key ?? 'unknown', doc: doc ?? null, lic: canonical ? record.license : licenses ?? null });
  }
  return { accepted, rejected };
}

function checkedUrl(candidate, base, endpointPath) {
  const url = new URL(candidate, base);
  const expected = new URL(endpointPath, base);
  if (url.origin !== expected.origin || url.pathname !== expected.pathname || url.username || url.password || url.hash) {
    throw new Error(`Unsafe Open5e URL: ${url.href}`);
  }
  return url;
}

async function fetchJson(url, fetchImpl, timeoutMs) {
  const response = await fetchImpl(url.href, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
  if (!response.ok) throw new Error(`Open5e HTTP ${response.status} for ${url.href}`);
  return response.json();
}

export async function fetchOpen5ePaginated(endpoint, { baseUrl = 'https://api.open5e.com/v2/', document = 'srd-2024', fetchImpl = fetch, pageSize = 100, maxPages = 10000, timeoutMs = 30000 } = {}) {
  const base = new URL(baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  if (!/^[a-z]+$/.test(endpoint)) throw new Error('Invalid Open5e endpoint');
  const endpointPath = `${endpoint}/`;
  let url = new URL(endpointPath, base);
  if (document !== null) url.searchParams.set('document__key', document);
  url.searchParams.set('limit', String(pageSize));
  const seenPages = new Set(), seenKeys = new Set(), results = [];
  let expectedCount;
  while (url) {
    url = checkedUrl(url.href, base, endpointPath);
    if (document !== null && url.searchParams.get('document__key') !== document) throw new Error('Open5e pagination lost document filter');
    if (seenPages.has(url.href) || seenPages.size >= maxPages) throw new Error('Open5e pagination cycle or page limit');
    seenPages.add(url.href);
    const data = await fetchJson(url, fetchImpl, timeoutMs);
    if (!data || !Array.isArray(data.results) || !Number.isSafeInteger(data.count) || data.count < 0 || !(data.next === null || typeof data.next === 'string')) throw new Error(`Invalid Open5e page: ${url.href}`);
    if (expectedCount === undefined) expectedCount = data.count;
    if (data.count !== expectedCount) throw new Error('Open5e count changed during pagination; retry complete snapshot');
    for (const row of data.results) {
      if (!row || typeof row.key !== 'string' || !row.key || seenKeys.has(row.key)) throw new Error(`Duplicate or missing Open5e key at ${url.href}`);
      seenKeys.add(row.key); results.push(row);
    }
    if (results.length > expectedCount || (data.next && !data.results.length)) throw new Error('Invalid Open5e pagination progress');
    url = data.next ? new URL(data.next, url) : null;
  }
  if (results.length !== expectedCount) throw new Error(`Incomplete Open5e snapshot: ${results.length}/${expectedCount}`);
  return results;
}

const keyOf = (value) => typeof value === 'string' ? value : value?.key;
const textOf = (value) => typeof value === 'string' ? value : value?.name ?? value?.key;
function slugOf(row, doc = documentKey(row)) {
  if (typeof row.key !== 'string') throw new Error('Missing source key');
  const slug = row.key.startsWith(`${doc}_`) ? row.key.slice(doc.length + 1) : row.key;
  // Open5e uses + in magic item identities. Encode rather than collapse it.
  return slug.replaceAll('+', '-plus-');
}
function nonnegative(raw, label) {
  if (raw === null || raw === undefined) return null;
  if (!(typeof raw === 'number' || typeof raw === 'string' && /^\d+(\.\d+)?$/.test(raw))) throw new Error(`Invalid ${label}`);
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid ${label}`);
  return value;
}
// Open5e uses zero for unpriced entries (notably magic items); never offer
// those as free stock. Keep the upstream value in provenance.
const open5eCost = (raw) => {
  const value = raw === null || raw === undefined || raw === '' ? null : parseCostToCp(`${raw} gp`);
  return value === 0 ? null : value;
};
function weightOf(row) {
  if (row.weight === null || row.weight === undefined) return null;
  if (row.weight_unit !== 'lb') throw new Error(`Unsupported weight unit for ${row.key}: ${row.weight_unit}`);
  return nonnegative(row.weight, 'weight');
}

export async function loadOpen5eBundle(options = {}) {
  const baseUrl = options.baseUrl ?? 'https://api.open5e.com/v2/';
  const base = new URL(baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  const docKey = options.document ?? 'srd-2024';
  if (!ALLOWED_DOCUMENTS.includes(docKey)) throw new Error(`Disallowed source document: ${docKey}`);
  const docUrl = checkedUrl(`documents/${encodeURIComponent(docKey)}/`, base, `documents/${encodeURIComponent(docKey)}/`);
  const detail = await fetchJson(docUrl, options.fetchImpl ?? fetch, options.timeoutMs ?? 30000);
  const documents = { [docKey]: detail };
  if (enforceLicenseGate([{ key: docKey, document: docKey }], documents).rejected.length) throw new Error(`Document license gate rejected ${docKey}`);
  const endpoints = ['items', 'weapons', 'armor', 'magicitems', 'spells', 'creatures', 'conditions', 'damagetypes', 'weaponproperties'];
  const raw = Object.fromEntries(await Promise.all(endpoints.map(async (endpoint) => [endpoint, await fetchOpen5ePaginated(endpoint, { ...options, baseUrl, document: ['conditions', 'damagetypes'].includes(endpoint) ? null : docKey })])));
  const accepted = {};
  for (const endpoint of endpoints) {
    if (['conditions', 'damagetypes'].includes(endpoint)) continue;
    const gated = enforceLicenseGate(raw[endpoint], documents);
    if (gated.rejected.length) throw new Error(`License gate rejected ${endpoint}: ${JSON.stringify(gated.rejected)}`);
    accepted[endpoint] = gated.accepted;
    if (['items', 'weapons', 'armor', 'magicitems', 'spells', 'creatures'].includes(endpoint) && !accepted[endpoint].length) throw new Error(`Empty required Open5e scope: ${endpoint}`);
  }
  const version = /5\.2\.1/.test(detail.name ?? '') ? '5.2.1' : /5\.2/.test(detail.name ?? '') ? '5.2' : null;
  if (!version) throw new Error(`Unrecognized SRD version in document ${docKey}`);
  const meta = (row, endpoint) => ({ slug: slugOf(row, docKey), nameEn: row.name, sourceDocument: docKey, license: 'CC-BY-4.0', srdVersion: version,
    provenance: { provider: 'open5e-v2', upstreamKey: row.key, sourceUrl: new URL(`${endpoint}/${encodeURIComponent(row.key)}/`, base).href, document: detail, upstream: row } });
  const itemsByWeapon = new Map(), itemsByArmor = new Map();
  for (const item of accepted.items) {
    for (const [field, index] of [['weapon', itemsByWeapon], ['armor', itemsByArmor]]) {
      const key = keyOf(item[field]);
      if (key) { if (index.has(key)) throw new Error(`Ambiguous ${field} item join: ${key}`); index.set(key, item); }
    }
  }
  const joined = (row, index) => {
    const item = index.get(row.key);
    if (!item) throw new Error(`Missing item economics for ${row.key}`);
    return item;
  };
  const weapons = accepted.weapons.map((row) => {
    const item = joined(row, itemsByWeapon), properties = row.properties;
    if (!Array.isArray(properties) || typeof row.is_simple !== 'boolean') throw new Error(`Invalid weapon: ${row.key}`);
    if (row.distance_unit !== 'feet') throw new Error(`Unsupported weapon distance: ${row.key}`);
    const masteries = properties.filter((p) => p.property?.type === 'Mastery');
    if (masteries.length !== 1) throw new Error(`Expected one weapon mastery: ${row.key}`);
    // SRD 5.2 weapon table: Dart is a ranged thrown weapon; Thrown alone
    // does not make a melee dagger, spear, etc. a ranged weapon.
    const ranged = properties.some((p) => p.property?.name === 'Ammunition') || slugOf(row, docKey) === 'dart';
    const result = { ...meta(row, 'weapons'), kind: 'weapon', category: `${row.is_simple ? 'simple' : 'martial'}_${ranged ? 'ranged' : 'melee'}`,
      damageDice: row.damage_dice, damageType: keyOf(row.damage_type), mastery: masteries[0].property.name.toLowerCase(),
      properties: properties.filter((p) => p.property?.type !== 'Mastery').map((p) => p.property.name.toLowerCase()),
      rangeNormalFt: row.range || null, rangeLongFt: row.long_range || null,
      versatileDice: properties.find((p) => p.property?.name === 'Versatile')?.detail ?? null,
      weightLb: weightOf(item), costCp: open5eCost(item.cost) };
    result.provenance.item = item;
    return result;
  });
  const armor = accepted.armor.map((row) => {
    const item = joined(row, itemsByArmor), shield = slugOf(row, docKey) === 'shield';
    const result = { ...meta(row, 'armor'), kind: 'armor', category: shield ? 'shield' : row.category,
      baseAc: row.ac_base, isBonusAc: shield, addsDexMod: row.ac_add_dexmod, dexModCap: row.ac_cap_dexmod,
      strMinimum: row.strength_score_required, stealthDisadvantage: row.grants_stealth_disadvantage,
      donTime: null, doffTime: null, weightLb: weightOf(item), costCp: open5eCost(item.cost) };
    result.provenance.item = item;
    return result;
  });
  const gear = accepted.items.filter((row) => !row.weapon && !row.armor).map((row) => ({ ...meta(row, 'items'), kind: 'gear',
    category: ({ tools: 'tool', mount: 'mount', potion: 'consumable' })[keyOf(row.category)] ?? 'adventuring_gear',
    weightLb: weightOf(row), costCp: open5eCost(row.cost), descriptionEn: row.desc }));
  const magicItems = accepted.magicitems.map((row) => ({ ...meta(row, 'magicitems'), kind: 'magic_item', category: keyOf(row.category),
    rarity: keyOf(row.rarity)?.replaceAll('-', '_'), requiresAttunement: row.requires_attunement,
    attunementNote: row.attunement_detail, descriptionEn: row.desc }));
  const spells = accepted.spells.map((row) => {
    if (['verbal','somatic','material','ritual','concentration'].some((field) => typeof row[field] !== 'boolean')) throw new Error(`Invalid spell flags: ${row.key}`);
    return { ...meta(row, 'spells'), kind: 'spell', level: row.level, school: keyOf(row.school),
    castingTime: row.casting_time, range: row.range_text, components: [['V', row.verbal], ['S', row.somatic], ['M', row.material]].filter(([, enabled]) => enabled).map(([name]) => name),
    materialComponent: row.material_specified, ritual: row.ritual, concentration: row.concentration, duration: row.duration,
    classes: row.classes.map((entry) => slugOf({ key: keyOf(entry) }, docKey)), descriptionEn: row.desc, higherLevelEn: row.higher_level || null };
  });
  const monsters = accepted.creatures.map((row) => {
    if (row.speed?.unit !== 'feet') throw new Error(`Unsupported creature distance: ${row.key}`);
    const defenses = row.resistances_and_immunities;
    const actions = (type) => row.actions.filter((entry) => entry.action_type === type).map(({ name, desc }) => ({ name, desc }));
    return { ...meta(row, 'creatures'), kind: 'monster', size: keyOf(row.size), creatureType: keyOf(row.type), alignment: row.alignment,
      cr: row.challenge_rating, xp: row.experience_points, ac: row.armor_class, hp: row.hit_points, hitDice: row.hit_dice,
      speeds: Object.fromEntries(Object.entries(row.speed).filter(([key]) => !['unit', 'hover'].includes(key))),
      abilities: Object.fromEntries([['str', 'strength'], ['dex', 'dexterity'], ['con', 'constitution'], ['int', 'intelligence'], ['wis', 'wisdom'], ['cha', 'charisma']].map(([key, source]) => [key, row.ability_scores[source]])),
      environments: row.environments.length ? row.environments.map(textOf) : null,
      damageResistances: defenses.damage_resistances.map(textOf), damageImmunities: defenses.damage_immunities.map(textOf), conditionImmunities: defenses.condition_immunities.map(textOf),
      senses: ['darkvision', 'blindsight', 'tremorsense', 'truesight'].filter((key) => row[`${key}_range`] !== null && row[`${key}_range`] !== undefined).map((key) => `${key} ${row[`${key}_range`]} feet`),
      languages: row.languages.as_string ? [row.languages.as_string] : [], actions: actions('ACTION'), bonusActions: actions('BONUS_ACTION'), reactions: actions('REACTION') };
  });
  const taxonomies = [];
  for (const [endpoint, kind] of [['conditions', 'condition'], ['damagetypes', 'damage_type']]) {
    for (const row of raw[endpoint]) {
      // Global taxonomy rows are shared across editions. Gate each description.
      const descriptions = (row.descriptions ?? []).filter((entry) => documentKey(entry) === docKey);
      if (!descriptions.length) continue;
      if (enforceLicenseGate(descriptions, documents).rejected.length) throw new Error(`Unlicensed taxonomy description: ${row.key}`);
      const { provenance } = meta({ ...row, document: docKey }, endpoint);
      provenance.upstream = { key: row.key, name: row.name, descriptions };
      taxonomies.push({ kind, slug: slugOf(row, docKey), nameEn: row.name, summaryEn: descriptions.map((entry) => entry.desc).join('\n\n'), license: 'CC-BY-4.0', sourceDocument: docKey, srdVersion: version, provenance });
    }
  }
  for (const row of accepted.weaponproperties.filter((entry) => entry.type === 'Mastery')) taxonomies.push({ ...meta(row, 'weaponproperties'), kind: 'weapon_mastery', slug: row.name.toLowerCase(), summaryEn: row.desc });
  return { bundle: { weapons, armor, gear, magicItems, spells, monsters, taxonomies }, documents, sourceVersion: version };
}

function validateBundle(bundle) {
  const parsed = {};
  const itemSlugs = new Set();
  for (const [group, schema] of Object.entries(SCHEMAS)) {
    if (!Array.isArray(bundle[group])) throw new Error(`Missing canonical scope: ${group}`);
    const identities = new Set();
    parsed[group] = bundle[group].map((value) => {
      const row = schema.parse(value), identity = `${row.kind}:${row.slug}`;
      if (identities.has(identity)) throw new Error(`Duplicate canonical identity: ${identity}`);
      identities.add(identity);
      if (group !== 'taxonomies' && enforceLicenseGate([row]).rejected.length) throw new Error(`Canonical license gate: ${identity}`);
      if (group === 'taxonomies' && row.license !== 'CC-BY-4.0') throw new Error(`Taxonomy license gate: ${identity}`);
      if (['weapons', 'armor', 'gear', 'magicItems'].includes(group)) {
        if (itemSlugs.has(row.slug)) throw new Error(`Conflicting item slug: ${row.slug}`);
        itemSlugs.add(row.slug);
      }
      return row;
    });
  }
  return JSON.parse(canonicalCatalogJson(parsed));
}

function publishLink(stable, target, versionDir) {
  const pending = `${stable}.pending-${crypto.randomUUID()}`;
  fs.symlinkSync(path.relative(path.dirname(stable), target), pending);
  // Existing regular artifacts are moved intact, never overwritten or removed.
  let moved;
  if (fs.existsSync(stable) && !fs.lstatSync(stable).isSymbolicLink()) {
    moved = path.join(versionDir, `previous-${path.basename(stable)}`);
    fs.renameSync(stable, moved);
  }
  try { fs.renameSync(pending, stable); }
  catch (error) { if (moved) fs.renameSync(moved, stable); throw error; }
}

/** Public synchronous builder retained for the supplied kit's consumers. */
export function buildSqliteFromCanonical({ outDir, sourceMode, bundle, localeRu = { locale: 'ru-RU', entries: {} }, mode = 'full', sourceVersion, documents = {} }) {
  if (!['full', 'diff'].includes(mode)) throw new Error(`Unsupported mode: ${mode}`);
  const payload = validateBundle(sourceMode==='open5e-v2'?reviewedSpells(fillReviewedArmorTimings(bundle)):bundle);
  const overlay = LocaleOverlaySchema.parse(localeRu);
  const baseLookup = localeLookup(payload,overlay);
  let bilingual, books;
  const version = sourceVersion ?? [...new Set(Object.values(payload).flat().filter((row) => row.srdVersion).map((row) => row.srdVersion))][0] ?? '5.2.1';
  if (Object.values(payload).flat().some((row) => row.srdVersion && row.srdVersion !== version)) throw new Error('Mixed SRD versions in canonical bundle');
  const manifest = CatalogManifestSchema.parse({ schemaVersion: 1, srdVersion: version, license: 'CC-BY-4.0', sourceMode,
    syncedAt: new Date().toISOString(), snapshotSha256: hash(payload), counts: Object.fromEntries(Object.entries(payload).map(([group, rows]) => [group, rows.length])) });
  const library = sourceMode==='open5e-v2'&&manifest.snapshotSha256===packBase?reviewedLibrary(payload,baseLookup):undefined;
  const lookup = row=>library?.entries[row.kind+':'+row.slug]??baseLookup(row);
  const compiled = compileNative(payload,lookup,manifest.snapshotSha256);
  const native = compiled.summary;
  const dbPath = path.join(outDir, DB_NAME);
  fs.mkdirSync(path.join(outDir, 'versions'), { recursive: true });
  const versionDir = fs.mkdtempSync(path.join(outDir, 'versions', `${manifest.syncedAt.replaceAll(':', '-')}-`));
  const snapshotPath = path.join(versionDir, DB_NAME);
  if (fs.existsSync(dbPath)) {
    const previous = new Database(dbPath, { readonly: true, fileMustExist: true });
    try {
      if (previous.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('Previous database integrity failure');
      if(!library && previous.prepare("SELECT 1 FROM sqlite_schema WHERE name='sync_meta'").get() &&
        previous.prepare("SELECT 1 FROM sync_meta WHERE key='reviewId'").get())throw Error('Reviewed catalog pinned: changed provider data requires an isolated --out and a new review');
      fs.writeFileSync(snapshotPath, previous.serialize(), { flag: 'wx' });
    } finally { previous.close(); }
  }
  const db = new Database(snapshotPath);
  const changes = { inserted: 0, changed: 0, unchanged: 0, retired: 0, reactivated: 0 };
  try {
    db.exec(fs.readFileSync(path.join(ROOT, 'src/srd-catalog/db-schema.sql'), 'utf8'));
    db.pragma('synchronous = FULL');
    db.exec(`CREATE TABLE IF NOT EXISTS catalog_sync_rows (
      entity_type TEXT NOT NULL, slug TEXT NOT NULL, content_sha256 TEXT NOT NULL,
      storage_sha256 TEXT NOT NULL, payload_json TEXT NOT NULL, active INTEGER NOT NULL,
      first_seen_at TEXT NOT NULL, changed_at TEXT NOT NULL, retired_at TEXT,
      PRIMARY KEY(entity_type,slug))`);
    const meta = db.prepare('INSERT INTO sync_meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    const syncRow = db.prepare(`INSERT INTO catalog_sync_rows(entity_type,slug,content_sha256,storage_sha256,payload_json,active,first_seen_at,changed_at,retired_at)
      VALUES (@type,@slug,@contentHash,@storageHash,@payload,1,@firstSeen,@now,NULL)
      ON CONFLICT(entity_type,slug) DO UPDATE SET content_sha256=excluded.content_sha256, storage_sha256=excluded.storage_sha256,
      payload_json=excluded.payload_json,active=1,changed_at=excluded.changed_at,retired_at=NULL`);
    // Adopt an existing catalog once, so entries absent from the new source
    // retire even when the previous builder did not maintain sync history.
    for (const table of ['items', 'spells', 'monsters', 'taxonomies']) {
      const columns = db.pragma(`table_info(${table})`);
      if (!columns.some((column) => column.name === 'active')) db.exec(`ALTER TABLE ${table} ADD COLUMN active INTEGER NOT NULL DEFAULT 1`);
      if (table === 'taxonomies' && !columns.some((column) => column.name === 'payload_json')) db.exec('ALTER TABLE taxonomies ADD COLUMN payload_json TEXT');
    }
    const inheritedAt = db.prepare("SELECT value FROM sync_meta WHERE key='syncedAt'").get()?.value ?? manifest.syncedAt;
    for (const table of ['items', 'spells', 'monsters', 'taxonomies']) {
      for (const stored of db.prepare(`SELECT * FROM ${table} WHERE active=1`).all()) {
        const row = stored.payload_json ? JSON.parse(stored.payload_json) : { kind:stored.kind,slug:stored.slug,nameEn:stored.name_en,summaryEn:stored.summary_en,license:stored.license };
        if (!db.prepare('SELECT 1 FROM catalog_sync_rows WHERE entity_type=? AND slug=?').get(row.kind,row.slug)) {
          const storage = { row,nameRu:stored.name_ru,summaryRu:stored.summary_ru ?? null };
          syncRow.run({type:row.kind,slug:row.slug,contentHash:hash({row}),storageHash:hash(storage),payload:JSON.stringify(row),firstSeen:inheritedAt,now:inheritedAt});
        }
      }
    }
    const existing = new Map(db.prepare('SELECT * FROM catalog_sync_rows').all().map((row) => [`${row.entity_type}:${row.slug}`, row]));
    const upsert = (table, columns, conflict) => db.prepare(`INSERT INTO ${table}(${columns.join(',')}) VALUES (${columns.map((key) => `@${key}`).join(',')})
      ON CONFLICT(${conflict}) DO UPDATE SET ${columns.filter((key) => !conflict.split(',').includes(key)).map((key) => `${key}=excluded.${key}`).join(',')}`);
    const item = upsert('items', ['slug','kind','name_en','name_ru','category','rarity','mastery','cost_cp','weight_lb','requires_attunement','source_document','license','payload_json','active'], 'slug');
    const spell = upsert('spells', ['slug','name_en','name_ru','level','school','ritual','concentration','classes_csv','source_document','license','payload_json','active'], 'slug');
    const monster = upsert('monsters', ['slug','name_en','name_ru','cr','xp','size','creature_type','environments_csv','ac','hp','source_document','license','payload_json','active'], 'slug');
    const taxonomy = upsert('taxonomies', ['kind','slug','name_en','name_ru','summary_en','summary_ru','license','payload_json','active'], 'kind,slug');
    const now = manifest.syncedAt, seen = new Set();
    const transaction = db.transaction(() => {
      for (const [group, rows] of Object.entries(payload)) for (const row of rows) {
        const type = row.kind, identity = `${type}:${row.slug}`;
        seen.add(identity);
        const nameRu = lookup(row)?.name ?? row.nameEn;
        const summaryRu = lookup(row)?.summary ?? row.summaryEn ?? null;
        const contentHash = hash({ row }), storageHash = hash({ row, nameRu, summaryRu, overlay: lookup(row) ?? null });
        const old = existing.get(identity);
        if (old?.active && old.content_sha256 === contentHash && old.storage_sha256 === storageHash) { changes.unchanged++; continue; }
        if (!old) changes.inserted++; else if (!old.active) changes.reactivated++; else changes.changed++;
        const shared = { slug: row.slug, name_en: row.nameEn, name_ru: nameRu, license: row.license, payload_json: JSON.stringify(row), active: 1 };
        if (['weapons','armor','gear','magicItems'].includes(group)) item.run({ ...shared, kind: type, category: row.category, rarity: row.rarity ?? null, mastery: row.mastery ?? null,
          cost_cp: row.costCp ?? null, weight_lb: row.weightLb ?? null, requires_attunement: row.requiresAttunement ? 1 : 0, source_document: row.sourceDocument });
        else if (group === 'spells') spell.run({ ...shared, level: row.level, school: row.school, ritual: +row.ritual, concentration: +row.concentration, classes_csv: `,${row.classes.join(',')},`, source_document: row.sourceDocument });
        else if (group === 'monsters') monster.run({ ...shared, cr: row.cr, xp: row.xp, size: row.size, creature_type: row.creatureType, environments_csv: row.environments === null ? null : `,${row.environments.join(',')},`, ac: row.ac, hp: row.hp, source_document: row.sourceDocument });
        else taxonomy.run({ ...shared, kind: type, summary_en: row.summaryEn, summary_ru: summaryRu });
        if (group !== 'taxonomies') {
          const keywords = `${row.slug} ${row.slug.replaceAll('-', ' ')} ${(lookup(row)?.aliases ?? []).join(' ')} ${(lookup(row)?.variants ?? []).join(' ')} ${row.category ?? ''} ${row.mastery ?? ''} ${row.damageType ?? ''} ${row.school ?? ''} ${row.creatureType ?? ''} ${row.classes?.join(' ') ?? ''} ${row.environments?.join(' ') ?? ''}`;
          const priorFts = db.prepare('SELECT rowid FROM catalog_fts WHERE entity_type=? AND slug=?').all(type, row.slug);
          if (priorFts.length > 1) throw new Error(`Duplicate FTS identity: ${identity}`);
          if (priorFts.length) db.prepare('UPDATE catalog_fts SET name_en=?,name_ru=?,keywords=? WHERE rowid=?').run(row.nameEn, nameRu, keywords, priorFts[0].rowid);
          else db.prepare('INSERT INTO catalog_fts(entity_type,slug,name_en,name_ru,keywords) VALUES (?,?,?,?,?)').run(type, row.slug, row.nameEn, nameRu, keywords);
        }
        syncRow.run({ type, slug: row.slug, contentHash, storageHash, payload: JSON.stringify(row), firstSeen: old?.first_seen_at ?? now, now });
      }
      for (const [identity, old] of existing) if (old.active && !seen.has(identity)) {
        db.prepare('UPDATE catalog_sync_rows SET active=0,retired_at=? WHERE entity_type=? AND slug=?').run(now, old.entity_type, old.slug);
        const table = ['weapon','armor','gear','magic_item'].includes(old.entity_type) ? 'items' : old.entity_type === 'spell' ? 'spells' : old.entity_type === 'monster' ? 'monsters' : 'taxonomies';
        if (table === 'taxonomies') db.prepare('UPDATE taxonomies SET active=0 WHERE kind=? AND slug=?').run(old.entity_type, old.slug);
        else if (table === 'items') db.prepare('UPDATE items SET active=0 WHERE kind=? AND slug=?').run(old.entity_type, old.slug);
        else db.prepare(`UPDATE ${table} SET active=0 WHERE slug=?`).run(old.slug);
        changes.retired++;
      }
      native.written = writeNativeIndex(db,compiled);
      upsertCanonicalBooks(db,loadJson(path.join(ROOT,'data/aetherion-canonical-books2024.json')));
      books=assertCanonicalBooksIntegrity(db);
      meta.run('bookSourceSha256',books.sourceSha256);
      if(library)meta.run('reviewId',library.reviewId);
      for (const [key, value] of Object.entries({ nativeSha256:native.nativeSha256, license: manifest.license, srdVersion: version, sourceMode, syncedAt: now, snapshotSha256: manifest.snapshotSha256, schemaVersion: '1', mode,
        counts: JSON.stringify(manifest.counts), documents: JSON.stringify(documents), changes: JSON.stringify(changes) })) meta.run(key, String(value));
    });
    transaction();
    bilingual = buildBilingualIndex(db,payload,lookup,sourceMode,library);
    if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('New database integrity failure');
    const reconstructed = Object.fromEntries(Object.keys(SCHEMAS).map((key) => [key, []]));
    const byKind = { weapon:'weapons',armor:'armor',gear:'gear',magic_item:'magicItems',spell:'spells',monster:'monsters',weapon_mastery:'taxonomies',condition:'taxonomies',damage_type:'taxonomies' };
    for (const row of db.prepare('SELECT entity_type,payload_json FROM catalog_sync_rows WHERE active=1').all()) reconstructed[byKind[row.entity_type]].push(JSON.parse(row.payload_json));
    if (hash(reconstructed) !== manifest.snapshotSha256) throw new Error('Persisted canonical snapshot hash mismatch');
    for (const [group, rows] of Object.entries(payload)) {
      const table = group === 'spells' ? 'spells' : group === 'monsters' ? 'monsters' : group === 'taxonomies' ? 'taxonomies' : 'items';
      for (const row of rows) {
        const stored = table === 'taxonomies' ? db.prepare('SELECT payload_json FROM taxonomies WHERE kind=? AND slug=? AND active=1').get(row.kind,row.slug)
          : db.prepare(`SELECT payload_json FROM ${table} WHERE slug=? AND active=1`).get(row.slug);
        if (!stored || hash({ row: JSON.parse(stored.payload_json) }) !== hash({ row })) throw new Error(`Domain readback mismatch: ${row.kind}:${row.slug}`);
      }
    }
  } finally { db.close(); }
  // Read back both views with the actual runtime services before advertising either.
  for (const Reader of [SrdCatalogService,UnifiedSrdCatalogService]) {
    const reader=new Reader(snapshotPath);
    try { reader.assertCatalogIntegrity(); } finally { reader.close(); }
  }
  // Run the real payment state machine, homonym regression and SQLite bridge before switching the active file.
  if (sourceMode==='open5e-v2' || sourceMode==='seed') {
    execFileSync(process.execPath,['--test','tests/aetherion-native-combat-bridge.test.mjs','tests/srd-homonym-disambiguation.test.mjs',
      ...(payload.spells.length && payload.spells.some(s=>s.slug==='shield')?['tests/native-gate.test.ts']:[])],
      {cwd:ROOT,env:{...process.env,AETHERION_NATIVE_TEST_DB:snapshotPath},stdio:['ignore','pipe','pipe']});
  }
  const canonicalDir = path.join(versionDir, 'canonical');
  fs.mkdirSync(canonicalDir);
  for (const [key, rows] of Object.entries(payload)) writeJson(path.join(canonicalDir, `${key}.json`), rows);
  const rejectionLog=path.join(versionDir,'native-rejections.json');
  writeJson(rejectionLog,compiled.report);
  writeJson(path.join(versionDir, 'manifest.json'), { ...manifest, changes, mode, bilingual, native, books });
  writeJson(path.join(versionDir, 'provenance.json'), documents);
  // The DB is the commit point: no fetch, validation, or DB write follows it.
  publishLink(path.join(outDir, 'canonical'), canonicalDir, versionDir);
  publishLink(path.join(outDir, 'manifest.json'), path.join(versionDir, 'manifest.json'), versionDir);
  publishLink(dbPath, snapshotPath, versionDir);
  return { manifest, dbPath, snapshotPath, versionDir, changes, bilingual, native, books, rejectionLog };
}

export async function syncSrd({ source = 'seed', mode = 'full', outDir = path.join(ROOT, 'data/srd-2024'), seedDir = path.join(ROOT, 'data/srd-2024/seed'), localeRuPath = path.join(ROOT, 'data/srd-2024/locales/ru-RU.json'), ...providerOptions } = {}) {
  if (!['seed','open5e-v2'].includes(source)) throw new Error(`Unsupported source: ${source}`);
  if (!['full','diff'].includes(mode)) throw new Error(`Unsupported mode: ${mode}`);
  const localeRu = loadJson(localeRuPath);
  const input = source === 'seed' ? { bundle: Object.fromEntries(Object.entries(SEED_FILES).map(([key,file]) => [key, loadJson(path.join(seedDir, `${file}.json`))])) } : await loadOpen5eBundle(providerOptions);
  return buildSqliteFromCanonical({ outDir: path.resolve(outDir), sourceMode: source, mode, localeRu, ...input });
}

export async function main(argv = process.argv.slice(2)) {
  const args = {};
  const allowed = new Set(['source','mode','out','seed-dir','locale','api-base','document']);
  for (const argument of argv) {
    const match = argument.match(/^--([^=]+)=(.+)$/);
    if (!match || !allowed.has(match[1]) || Object.hasOwn(args,match[1])) throw new Error(`Invalid argument: ${argument}`);
    args[match[1]] = match[2];
  }
  const result = await syncSrd({ source: args.source ?? 'seed', mode: args.mode ?? 'full', outDir: path.resolve(ROOT,args.out ?? 'data/srd-2024'),
    ...(args['seed-dir'] ? { seedDir: path.resolve(args['seed-dir']) } : {}), ...(args.locale ? { localeRuPath: path.resolve(args.locale) } : {}),
    ...(args['api-base'] ? { baseUrl: args['api-base'] } : {}), ...(args.document ? { document: args.document } : {}) });
  console.log(JSON.stringify({ status: 'ok', ...result }, null, 2));
  return result;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((error) => {
  console.error(JSON.stringify({ status:'error', component:'srd-sync', operation:'sync', timestamp:new Date().toISOString(), message:error.message }));
  process.exitCode = 1;
});
