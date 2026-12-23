import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { SrdCatalogService } from '../src/srd-catalog/catalog-service.ts';
import { WeaponSchema, ArmorSchema, GearSchema, MagicItemSchema, SpellSchema, MonsterSchema, TaxonomyEntrySchema, canonicalCatalogJson } from '../src/srd-catalog/schema.ts';

const seedRoot = new URL('../data/srd-2024/seed/', import.meta.url);
const load = (name: string) => JSON.parse(readFileSync(new URL(`${name}.json`, seedRoot), 'utf8'));
const ddl = readFileSync(new URL('../src/srd-catalog/db-schema.sql', import.meta.url), 'utf8');
function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'aetherion-srd-service-'));
  const file = path.join(dir, 'catalog.sqlite');
  const db = new Database(file);
  db.exec(ddl);
  const payload = {
    weapons: load('weapons').map((entry: unknown) => WeaponSchema.parse(entry)),
    armor: load('armor').map((entry: unknown) => ArmorSchema.parse(entry)),
    gear: load('gear').map((entry: unknown) => GearSchema.parse(entry)),
    magicItems: load('magic-items').map((entry: unknown) => MagicItemSchema.parse(entry)),
    spells: load('spells').map((entry: unknown) => SpellSchema.parse(entry)),
    monsters: load('monsters').map((entry: unknown) => MonsterSchema.parse(entry)),
    taxonomies: load('taxonomies').map((entry: unknown) => TaxonomyEntrySchema.parse(entry)),
  };
  const insert = (table: string, row: Record<string, unknown>) => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(',')}) VALUES (${Object.keys(row).map(() => '?').join(',')})`).run(...Object.values(row));
  for (const entry of [...payload.weapons, ...payload.armor, ...payload.gear, ...payload.magicItems]) {
    const nameRu = entry.slug === 'longsword' ? 'Длинный меч' : entry.nameEn;
    insert('items', {slug:entry.slug,kind:entry.kind,name_en:entry.nameEn,name_ru:nameRu,category:entry.category,rarity:entry.kind==='magic_item'?entry.rarity:null,mastery:entry.kind==='weapon'?entry.mastery:null,cost_cp:entry.kind==='magic_item'?null:entry.costCp,weight_lb:entry.kind==='magic_item'?null:entry.weightLb,requires_attunement:entry.kind==='magic_item'&&entry.requiresAttunement?1:0,source_document:entry.sourceDocument,license:entry.license,payload_json:JSON.stringify(entry)});
    insert('catalog_fts', {entity_type:entry.kind,slug:entry.slug,name_en:entry.nameEn,name_ru:nameRu,keywords:entry.slug==='longsword'?'long sword клинок':entry.slug.replaceAll('-', ' ')});
  }
  for (const entry of payload.spells) {
    insert('spells', {slug:entry.slug,name_en:entry.nameEn,name_ru:entry.nameEn,level:entry.level,school:entry.school,ritual:entry.ritual?1:0,concentration:entry.concentration?1:0,classes_csv:`,${entry.classes.join(',')},`,source_document:entry.sourceDocument,license:entry.license,payload_json:JSON.stringify(entry)});
    insert('catalog_fts', {entity_type:'spell',slug:entry.slug,name_en:entry.nameEn,name_ru:entry.nameEn,keywords:entry.slug.replaceAll('-', ' ')});
  }
  for (const entry of payload.monsters) {
    insert('monsters', {slug:entry.slug,name_en:entry.nameEn,name_ru:entry.nameEn,cr:entry.cr,xp:entry.xp,size:entry.size,creature_type:entry.creatureType,environments_csv:entry.environments===null?null:`,${entry.environments.join(',')},`,ac:entry.ac,hp:entry.hp,source_document:entry.sourceDocument,license:entry.license,payload_json:JSON.stringify(entry)});
    insert('catalog_fts', {entity_type:'monster',slug:entry.slug,name_en:entry.nameEn,name_ru:entry.nameEn,keywords:entry.slug.replaceAll('-', ' ')});
  }
  for (const entry of payload.taxonomies) insert('taxonomies', {kind:entry.kind,slug:entry.slug,name_en:entry.nameEn,name_ru:entry.nameEn,summary_en:entry.summaryEn,summary_ru:entry.summaryEn,license:entry.license,payload_json:JSON.stringify(entry)});
  const sha = createHash('sha256').update(canonicalCatalogJson(payload)).digest('hex');
  for (const [key,value] of Object.entries({license:'CC-BY-4.0',srdVersion:'5.2.1',schemaVersion:'1',snapshotSha256:sha})) insert('sync_meta', {key,value});
  db.close();
  return {dir,file,sha};
}

test('offline service validates content and preserves file bytes on read', () => {
  const {dir,file,sha} = fixture();
  const before = readFileSync(file);
  const files = readdirSync(dir);
  const service = new SrdCatalogService(file);
  try {
    assert.equal(service.assertCatalogIntegrity().snapshotSha256, sha);
    assert.equal(service.getItemBySlug('longsword')?.displayName, 'Длинный меч');
    assert.equal(service.getItemBySlug('longsword', 'en-US')?.displayName, 'Longsword');
    assert.equal(service.getItemBySlug('absent'), null);
    assert.equal(service.getSpellBySlug('absent'), null);
    assert.equal(service.getMonsterBySlug('absent'), null);
  } finally { service.close(); }
  assert.deepEqual(readFileSync(file), before);
  assert.deepEqual(readdirSync(dir), files);
  assert.throws(() => new SrdCatalogService(path.join(dir, 'absent.sqlite')));
  assert.equal(existsSync(path.join(dir, 'absent.sqlite')), false);
});

test('FTS5 searches RU/EN names and variants using literal safe prefix terms', () => {
  const {file} = fixture();
  const service = new SrdCatalogService(file);
  try {
    for (const query of ['ДЛИННЫЙ МЕЧ', 'длин меч', 'longsword', 'long sword', 'КЛИНОК', '"long" + sword*']) assert.deepEqual(service.searchItems({query}).map(x => x.slug), ['longsword'], query);
    for (const query of ['"', '*', '%', 'name_ru:', 'longsword OR dagger', "'; DROP TABLE items; --"]) assert.doesNotThrow(() => service.searchItems({query}));
    assert.equal(service.searchItems({query:'%'}).length, 0);
    assert.equal(service.searchItems({query:'longsword OR dagger'}).length, 0);
    assert.equal(service.listSpells({query:'detect mag'})[0]?.slug, 'detect-magic');
    assert.equal(service.findMonsters({query:'owlb'})[0]?.slug, 'owlbear');
  } finally { service.close(); }
});

test('filters keep exact CSV membership, finite limits and retired row boundaries', () => {
  const {file} = fixture();
  const db = new Database(file);
  db.prepare("UPDATE items SET active=0 WHERE slug='longsword'").run();
  db.close();
  const service = new SrdCatalogService(file);
  try {
    assert.equal(service.getItemBySlug('longsword'), null);
    assert.deepEqual(service.searchItems({query:'клинок'}), []);
    assert.deepEqual(service.listSpells({classId:'%'}), []);
    assert.deepEqual(service.findMonsters({environment:'%'}), []);
    assert.throws(() => service.searchItems({limit:Infinity}), /finite integer/);
    assert.throws(() => service.searchItems({maxCostCp:NaN}), /finite/);
    assert.throws(() => service.findMonsters({minCr:Infinity}), /finite/);
    assert.throws(() => service.listSpells({query:'x'.repeat(513)}), /512/);
  } finally { service.close(); }
});

test('integrity rejects changed payload, projection, license, FTS and missing version', () => {
  for (const [sql,pattern] of [
    ["UPDATE items SET payload_json=json_set(payload_json,'$.costCp',1) WHERE slug='longsword'", /projection mismatch|digest mismatch/],
    ["UPDATE items SET cost_cp=1 WHERE slug='longsword'", /projection mismatch/],
    ["UPDATE sync_meta SET value='OGL-1.0a' WHERE key='license'", /license/],
    ["UPDATE catalog_fts SET name_ru='Изменено' WHERE slug='longsword' AND entity_type='weapon'", /FTS/],
    ["INSERT INTO catalog_fts SELECT * FROM catalog_fts WHERE entity_type='weapon' AND slug='longsword'", /FTS identity mismatch/],
    ["UPDATE catalog_fts SET slug='not-the-longsword' WHERE entity_type='weapon' AND slug='longsword'", /FTS identity mismatch/],
    ["UPDATE sync_meta SET value='' WHERE key='srdVersion'", /SRD version/],
    ["UPDATE sync_meta SET value='2' WHERE key='schemaVersion'", /schema version/],
  ] as const) {
    const {file} = fixture();
    const db = new Database(file); db.exec(sql); db.close();
    const service = new SrdCatalogService(file);
    try { assert.throws(() => service.assertCatalogIntegrity(), pattern); } finally { service.close(); }
  }
});

test('schema rejects non-SRD licensing and preserves source provenance and unknown values', () => {
  const weapon = load('weapons')[0];
  assert.throws(() => WeaponSchema.parse({...weapon,license:'OGL-1.0a'}));
  assert.throws(() => WeaponSchema.parse({...weapon,sourceDocument:'phb-2024'}));
  const parsed = WeaponSchema.parse({...weapon,costCp:null,weightLb:null,provenance:{provider:'verified-fixture'},sourcePage:100});
  assert.equal(parsed.costCp, null); assert.equal(parsed.weightLb, null);
  assert.equal(parsed.sourcePage, 100); assert.deepEqual(parsed.provenance, {provider:'verified-fixture'});
  assert.equal(canonicalCatalogJson({weapons:[{slug:'b',kind:'weapon',a:1},{slug:'a',kind:'weapon',b:2}]}),canonicalCatalogJson({weapons:[{b:2,kind:'weapon',slug:'a'},{a:1,slug:'b',kind:'weapon'}]}));
});
