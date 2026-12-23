PRAGMA journal_mode = PERSIST;
PRAGMA temp_store = MEMORY;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  slug TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('weapon','armor','gear','magic_item')),
  name_en TEXT NOT NULL,
  name_ru TEXT NOT NULL,
  category TEXT NOT NULL,
  rarity TEXT,
  mastery TEXT,
  cost_cp INTEGER,
  weight_lb REAL,
  requires_attunement INTEGER NOT NULL DEFAULT 0,
  source_document TEXT NOT NULL,
  license TEXT NOT NULL CHECK(license = 'CC-BY-4.0'),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json))
);

CREATE INDEX IF NOT EXISTS idx_items_kind_category ON items(kind, category);
CREATE INDEX IF NOT EXISTS idx_items_cost ON items(cost_cp);
CREATE INDEX IF NOT EXISTS idx_items_rarity ON items(rarity);
CREATE INDEX IF NOT EXISTS idx_items_mastery ON items(mastery);

CREATE TABLE IF NOT EXISTS spells (
  slug TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_ru TEXT NOT NULL,
  level INTEGER NOT NULL CHECK(level BETWEEN 0 AND 9),
  school TEXT NOT NULL,
  ritual INTEGER NOT NULL DEFAULT 0,
  concentration INTEGER NOT NULL DEFAULT 0,
  classes_csv TEXT NOT NULL,
  source_document TEXT NOT NULL,
  license TEXT NOT NULL CHECK(license = 'CC-BY-4.0'),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json))
);

CREATE INDEX IF NOT EXISTS idx_spells_level_school ON spells(level, school);
CREATE INDEX IF NOT EXISTS idx_spells_ritual ON spells(ritual);

CREATE TABLE IF NOT EXISTS monsters (
  slug TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_ru TEXT NOT NULL,
  cr REAL NOT NULL,
  xp INTEGER NOT NULL,
  size TEXT NOT NULL,
  creature_type TEXT NOT NULL,
  environments_csv TEXT,
  ac INTEGER NOT NULL,
  hp INTEGER NOT NULL,
  source_document TEXT NOT NULL,
  license TEXT NOT NULL CHECK(license = 'CC-BY-4.0'),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json))
);

CREATE INDEX IF NOT EXISTS idx_monsters_cr ON monsters(cr);
CREATE INDEX IF NOT EXISTS idx_monsters_type ON monsters(creature_type);

CREATE TABLE IF NOT EXISTS taxonomies (
  kind TEXT NOT NULL,
  slug TEXT NOT NULL,
  name_en TEXT NOT NULL,
  name_ru TEXT NOT NULL,
  summary_en TEXT NOT NULL,
  summary_ru TEXT NOT NULL,
  license TEXT NOT NULL CHECK(license = 'CC-BY-4.0'),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  payload_json TEXT CHECK(payload_json IS NULL OR json_valid(payload_json)),
  PRIMARY KEY (kind, slug)
);

CREATE VIRTUAL TABLE IF NOT EXISTS catalog_fts USING fts5(
  entity_type UNINDEXED,
  slug UNINDEXED,
  name_en,
  name_ru,
  keywords,
  tokenize = 'unicode61 remove_diacritics 2',
  prefix = '2 3 4'
);
