import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'
import { buildCatalogV2 } from '../scripts/build-catalog-v2.mjs'
import { openCampaignCatalogPins } from '../src/catalog-v2/campaign-pins.ts'
import { queryCatalog } from '../src/catalog-v2/query.ts'
import { openVerifiedCatalog } from '../src/catalog-v2/runtime.ts'
import { facetedReference } from '../src/catalog-v2/selection.ts'
import { resolveWorldCommand } from '../src/world-intent.ts'
import { NativeRepository } from '../src/srd-adapter/runtime-repository.ts'
import { matchCombatAction } from '../src/table-combat-intent.ts'
import { projectSoloPlayerView } from '../src/player-visibility.ts'

test('BUG-01 (Structured weaponId + Cross-World): resolveWorldCommand checks action.weaponId with ZERO label parsing (even when label is plain "Attack"/"Атаковать")', () => {
  // World A: High Fantasy — real game button label has NO weapon name at all ("Атаковать")
  const fantasyRoster = {
    lexicon: [
      { canonicalId: 'item:longsword', diegeticName: 'Длинный меч', aliases: ['меч', 'longsword'] },
      { canonicalId: 'item:longbow', diegeticName: 'Длинный лук', aliases: ['лук', 'longbow'] },
    ],
  } as any
  const fantasyActions = [{ id: 'attack', weaponId: 'longsword', label: 'Атаковать' }] as any
  assert.deepEqual(resolveWorldCommand('атакую длинный меч', fantasyRoster, fantasyActions), { id: 'attack' })
  const bowResult = resolveWorldCommand('стреляю длинный лук', fantasyRoster, fantasyActions)
  assert.notEqual(bowResult && 'id' in bowResult ? bowResult.id : undefined, 'attack', 'Must not silently attack with Longsword when player asked to shoot Longbow')

  // World B: Non-Magical Hard Sci-Fi — plain "Attack" button label, renamed diegetic items
  const scifiRoster = {
    lexicon: [
      { canonicalId: 'item:longsword', diegeticName: 'Vibroblade', aliases: ['blade'] },
      { canonicalId: 'item:longbow', diegeticName: 'Rail Carbine', aliases: ['carbine'] },
    ],
  } as any
  const scifiActions = [{ id: 'attack', weaponId: 'longsword', label: 'Attack' }] as any
  assert.deepEqual(resolveWorldCommand('attack with vibroblade', scifiRoster, scifiActions), { id: 'attack' })
  const carbineResult = resolveWorldCommand('shoot rail carbine', scifiRoster, scifiActions)
  assert.notEqual(carbineResult && 'id' in carbineResult ? carbineResult.id : undefined, 'attack', 'Must not silently attack with Vibroblade when player asked to shoot Rail Carbine')
})

test('BUG-02 (S6): word-boundary FTS fallback prevents "spell Light" from silently resolving to "Lightning Bolt"', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aetherion-bug02-'))
  const file = path.join(dir, 'srd.sqlite')
  const wdb = new Database(file)
  wdb.exec(`CREATE TABLE items(slug TEXT,kind TEXT,name_en TEXT,name_ru TEXT,license TEXT,active INTEGER,payload_json TEXT);
    CREATE TABLE spells(slug TEXT,name_en TEXT,name_ru TEXT,level INTEGER,license TEXT,active INTEGER,payload_json TEXT);
    CREATE TABLE monsters(slug TEXT,name_en TEXT,name_ru TEXT,license TEXT,active INTEGER,payload_json TEXT);`)
  const spell = wdb.prepare('INSERT INTO spells VALUES (?,?,?,?,?,1,?)')
  spell.run('lightning-bolt', 'Lightning Bolt', 'Молния', 3, 'CC-BY-4.0', JSON.stringify({ level: 3 }))
  spell.run('chain-lightning', 'Chain Lightning', 'Цепная молния', 6, 'CC-BY-4.0', JSON.stringify({ level: 6 }))
  spell.run('shillelagh', 'Shillelagh', 'Волшебная дубинка', 0, 'CC-BY-4.0', JSON.stringify({ level: 0 }))
  wdb.close()
  const rdb = new Database(file, { readonly: true })
  try {
    const repo = new NativeRepository(rdb)
    const lightRes = repo.lookup('spell Light', 'en-US')
    assert.equal(lightRes.status, 'not_found', '"spell Light" must not silently match "Lightning Bolt"')
    const clubRes = repo.lookup('кастую Дубинка', 'ru-RU')
    assert.equal(clubRes.status, 'resolved')
    assert.equal(clubRes.entity.entityKey, 'spell:shillelagh')
  } finally {
    rdb.close()
  }
})

test('BUG-03 (CE-13): rulesReference in src/srd-catalog/gm.ts wires catalogReferenceTargets for canonical_key_aliases', () => {
  const gmSrc = fs.readFileSync(path.resolve('src/srd-catalog/gm.ts'), 'utf8')
  assert.match(gmSrc, /catalogReferenceTargets\(/, 'src/srd-catalog/gm.ts must call catalogReferenceTargets() so canonical_key_aliases is live')

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aetherion-bug03-'))
  const built = buildCatalogV2(dir)
  const manifest = JSON.parse(fs.readFileSync('docs/srd-review/manifest.json', 'utf8'))
  const cat = openVerifiedCatalog(built.path, built.sha256, {
    snapshotSha256: manifest.catalogSnapshotSha256,
    bilingualSha256: manifest.unifiedSnapshotSha256,
  })
  try {
    const goblinTargets = cat.db
      .prepare("SELECT entity_id FROM canonical_key_aliases WHERE legacy_key='monster:goblin' ORDER BY entity_id")
      .pluck()
      .all()
    assert.deepEqual(goblinTargets, ['monster:goblin-boss', 'monster:goblin-minion', 'monster:goblin-warrior'])
    const lightTargets = cat.db
      .prepare("SELECT entity_id FROM canonical_key_aliases WHERE legacy_key='rule:light'")
      .pluck()
      .all()
    assert.deepEqual(lightTargets, [])
  } finally {
    cat.close()
  }
})

test('BUG-04 (CE-08): deleting a mandatory catalog pin row is blocked by DB trigger', () => {
  const db = new Database(':memory:')
  db.exec('CREATE TABLE campaigns(id TEXT PRIMARY KEY, owner TEXT, state_version INTEGER, state TEXT)')
  db.prepare("INSERT INTO campaigns VALUES('c-v2','p1',1,'{}')").run()
  const id = { snapshotSha256: 'a'.repeat(64), registrySha256: 'b'.repeat(64) }
  const pins = openCampaignCatalogPins(db, () => id)
  pins.pinNew('c-v2', pins.capture())
  assert.throws(() => {
    db.prepare("DELETE FROM campaign_catalog_pins WHERE campaign_id='c-v2'").run()
  }, /immutable_catalog_pin/, 'Mandatory catalog pin row must not be silently deletable')
  db.pragma('recursive_triggers = OFF')
  assert.throws(() => db.exec("UPDATE campaign_catalog_pins SET registry_sha256=lower(hex(randomblob(32)))"), /immutable_catalog_pin/)
  assert.throws(() => db.exec('INSERT OR REPLACE INTO campaign_catalog_pins SELECT * FROM campaign_catalog_pins'), /immutable_catalog_pin/)
  assert.equal(openCampaignCatalogPins(db, () => id).verify('c-v2')?.registrySha256, id.registrySha256)
  db.close()
})

test('BUG-07a (CE-06): queryCatalog supports recursive exclude concept filter', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aetherion-bug07a-'))
  const built = buildCatalogV2(dir)
  const db = new Database(built.path, { readonly: true })
  try {
    const undead = queryCatalog(db, { domain: 'monster', all: ['ctype:undead'], limit: 128 })
    assert.ok(undead.length > 0, 'Catalog must contain undead monsters')
    const undeadIds = new Set(undead.map((x) => x.entityId))
    const withoutUndead = queryCatalog(db, { domain: 'monster', exclude: ['ctype:undead'], limit: 128 } as any)
    assert.ok(withoutUndead.length > 0, 'Catalog must contain non-undead monsters')
    assert.equal(
      withoutUndead.filter((x) => undeadIds.has(x.entityId)).length,
      0,
      'exclude:["ctype:undead"] must filter out all undead entities'
    )
  } finally {
    db.close()
  }
})

test('BUG-07b (CE-06): facetedReference explicitly rejects active-magic queries as instance-only state', () => {
  const ruSlash = facetedReference('Предмет / активная магия', 'ru-RU')
  assert.ok(ruSlash && /состояние конкретного предмета/i.test(ruSlash), `Expected RU active-magic rejection, got: ${ruSlash}`)
  const enPlain = facetedReference('active magic', 'en-US')
  assert.ok(enPlain && /world instance/i.test(enPlain), `Expected EN active-magic rejection, got: ${enPlain}`)
})
test('BUG-11 (Label-free party combat): matchCombatAction rejects mismatched action.weaponId even when label omits " · " separator', () => {
  const actions = [{ id: 'attack:goblin-1', weaponId: 'longbow', label: 'Attack Goblin' }] as any
  const targets = [{ id: 'goblin-1', name: 'Goblin', aliases: ['goblin'], side: 'enemy' }] as any
  const mismatch = matchCombatAction('Attack Goblin', actions, targets, 'hero-1', { weapon: 'longsword' })
  assert.equal(mismatch, undefined, 'Mismatched structured weaponId must be rejected even if label has no " · " separator')
  const match = matchCombatAction('Attack Goblin', actions, targets, 'hero-1', { weapon: 'longbow' })
  assert.equal(match?.id, 'attack:goblin-1')
})

test('BUG-12 (Label-free visibility): projectSoloPlayerView preserves public DC=10 for death/malnutrition saves via structured roll.kind even when label is diegetically renamed', () => {
  const baseState = { config: { strictDnd2024: true, locale: 'ru-RU' } } as any
  const baseView = {
    locale: 'ru-RU',
    actions: [],
    lastRoll: {
      kind: 'death',
      label: 'Критическая проверка жизнеобеспечения',
      test: 'save',
      dc: 10,
      bonus: 0,
      face: 12,
      total: 12,
      success: true,
    },
  } as any
  const projected: any = projectSoloPlayerView(baseView, baseState)
  assert.equal(projected.lastRoll.dc, 10, 'Death save DC=10 must stay public via structured kind even after diegetic label rename')
  assert.equal(projected.lastRoll.dcVisibility, 'public')
  assert.equal(projected.lastRoll.roller, 'hero')
})
