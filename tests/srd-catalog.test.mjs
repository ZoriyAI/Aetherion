import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { SrdCatalogService } from '../src/srd-catalog/catalog-service.ts';
import { enforceLicenseGate, parseCostToCp } from '../scripts/sync-srd-2024.mjs';

const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'aetherion-srd-test-'));

test('SRD-01: License gate strictly accepts only CC-BY-4.0 SRD 2024 records and rejects 3rd-party/OGL', () => {
  const { accepted, rejected } = enforceLicenseGate([
    { slug: 'longsword', sourceDocument: 'srd-5.2.1', license: 'CC-BY-4.0' },
    { slug: 'kp-homebrew-blade', sourceDocument: 'tob3', license: 'OGL-1.0a' },
    { slug: 'wiki-scrape', sourceDocument: 'phb-2024-non-srd', license: 'ALL-RIGHTS-RESERVED' },
  ]);
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0].slug, 'longsword');
  assert.equal(rejected.length, 2);
});

test('SRD-02: Currency parser normalizes cp/sp/ep/gp/pp accurately to integer copper pieces', () => {
  assert.equal(parseCostToCp('15 gp'), 1500);
  assert.equal(parseCostToCp('5 sp'), 50);
  assert.equal(parseCostToCp('2 ep'), 100);
  assert.equal(parseCostToCp('1 pp'), 1000);
  assert.equal(parseCostToCp('1 cp'), 1);
});

test('SRD-03: Offline seed sync builds valid SQLite DB, verifies integrity, and serves RU/EN AI-GM queries', () => {
  execFileSync(process.execPath, ['scripts/sync-srd-2024.mjs', '--source=seed', `--out=${tmpOut}`], {
    stdio: 'pipe',
  });
  const dbPath = path.join(tmpOut, 'aetherion-srd-2024.sqlite');
  assert.ok(fs.existsSync(dbPath), 'SQLite DB must be generated');

  const catalog = new SrdCatalogService(dbPath);
  try {
    const meta = catalog.assertCatalogIntegrity();
    assert.equal(meta.license, 'CC-BY-4.0');
    assert.equal(meta.srdVersion, '5.2.1');

    // AI-GM Simulation 1: Russian item lookup + Errata PHB 2024 v1.0 Shield don/doff = 1 Action
    const sword = catalog.getItemBySlug('longsword', 'ru-RU');
    assert.equal(sword?.displayName, 'Длинный меч');
    assert.equal(sword?.data.kind, 'weapon');
    if (sword?.data.kind === 'weapon') {
      assert.equal(sword.data.costCp, 1500);
      assert.equal(sword.data.mastery, 'sap');
    }

    const shield = catalog.getItemBySlug('shield', 'en-US');
    assert.equal(shield?.data.kind, 'armor');
    if (shield?.data.kind === 'armor') {
      // SRD 5.2.1 p. 92 specifies which action.
      assert.equal(shield.data.donTime, '1 Utilize Action');
      assert.equal(shield.data.doffTime, '1 Utilize Action');
    }

    // AI-GM Simulation 2: Shop budget filter (<= 25 GP = 2500 CP)
    const affordableWeapons = catalog.searchItems({ kind: 'weapon', maxCostCp: 2500, locale: 'ru-RU' });
    assert.deepEqual(affordableWeapons.map((w) => w.slug), ['dagger', 'longsword', 'rapier']);

    // AI-GM Simulation 3: Monster encounter lookup by CR & forest biome
    const forestFoes = catalog.findMonsters({ minCr: 0.25, maxCr: 3, environment: 'forest', locale: 'ru-RU' });
    assert.deepEqual(forestFoes.map((m) => m.slug), ['goblin-warrior', 'owlbear']);

    // AI-GM Simulation 4: Ritual spells lookup
    const rituals = catalog.listSpells({ ritual: true, locale: 'ru-RU' });
    assert.equal(rituals.length, 1);
    assert.equal(rituals[0].slug, 'detect-magic');

    // AI-GM Simulation 5: All 8 Weapon Masteries taxonomy
    const masteries = catalog.getTaxonomy('weapon_mastery', 'ru-RU');
    assert.equal(masteries.length, 8);
  } finally {
    catalog.close();
  }
});
