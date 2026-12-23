PRAGMA journal_mode = PERSIST;
PRAGMA temp_store = MEMORY;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS unified_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entities (
  entity_key TEXT PRIMARY KEY,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  domain TEXT NOT NULL,
  slug TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_ru TEXT NOT NULL,
  desc_en TEXT NOT NULL,
  desc_ru TEXT NOT NULL,
  category TEXT NOT NULL,
  subcategory TEXT NOT NULL,
  tags_json TEXT NOT NULL CHECK(json_valid(tags_json)),
  cost_cp INTEGER,
  weight_lb REAL,
  cr REAL,
  rarity TEXT,
  environments_csv TEXT NOT NULL,
  license TEXT NOT NULL CHECK(license = 'CC-BY-4.0'),
  ruleset_tier TEXT NOT NULL,
  mechanics_json TEXT NOT NULL CHECK(json_valid(mechanics_json)),
  provenance_json TEXT NOT NULL CHECK(json_valid(provenance_json))
);

CREATE INDEX IF NOT EXISTS idx_entities_domain_cat ON entities(domain, category, subcategory);
CREATE INDEX IF NOT EXISTS idx_entities_cost ON entities(cost_cp);
CREATE INDEX IF NOT EXISTS idx_entities_cr ON entities(cr);
CREATE INDEX IF NOT EXISTS idx_entities_rarity ON entities(rarity);

CREATE TABLE IF NOT EXISTS quality_gaps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  entity_key TEXT NOT NULL,
  gap_code TEXT NOT NULL,
  worker_role TEXT NOT NULL,
  severity TEXT NOT NULL,
  detail TEXT NOT NULL,
  FOREIGN KEY (entity_key) REFERENCES entities(entity_key)
);

CREATE INDEX IF NOT EXISTS idx_gaps_role ON quality_gaps(worker_role);
CREATE INDEX IF NOT EXISTS idx_gaps_entity ON quality_gaps(entity_key);

CREATE VIRTUAL TABLE IF NOT EXISTS entities_fts USING fts5(
  entity_key UNINDEXED,
  domain,
  category,
  name_en,
  name_ru,
  desc_en,
  desc_ru,
  tags,
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '2 3 4'
);
