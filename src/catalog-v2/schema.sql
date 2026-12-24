-- A new file for each revision. Never rename, replace or drop the parents of a live campaign.
PRAGMA user_version=2;
CREATE TABLE catalog_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL) STRICT;
CREATE TABLE vocab_axes(axis TEXT PRIMARY KEY, multiple INTEGER NOT NULL CHECK(multiple IN(0,1))) STRICT;
CREATE TABLE concepts(
 concept_id TEXT PRIMARY KEY,axis TEXT NOT NULL REFERENCES vocab_axes, parent TEXT,
 ru TEXT NOT NULL,en TEXT NOT NULL,UNIQUE(axis,concept_id),
 FOREIGN KEY(axis,parent) REFERENCES concepts(axis,concept_id)
) STRICT;
-- Only existing parents can be inserted. A published definition is immutable.
CREATE TRIGGER fixed_concept BEFORE UPDATE ON concepts BEGIN SELECT RAISE(ABORT,'immutable concept'); END;
CREATE TRIGGER no_self_parent BEFORE INSERT ON concepts WHEN NEW.parent=NEW.concept_id
 BEGIN SELECT RAISE(ABORT,'self parent'); END;
CREATE TABLE catalog_entities(
 entity_id TEXT PRIMARY KEY,legacy_key TEXT NOT NULL UNIQUE,
 domain TEXT NOT NULL CHECK(domain IN ('spell','gear','magic_item','armor','weapon','monster','rule_taxonomy')),
 category TEXT NOT NULL,name_ru TEXT NOT NULL,name_en TEXT NOT NULL,
 admission TEXT NOT NULL CHECK(admission IN ('accepted','reference','rejected')),
 magic_nature TEXT NOT NULL DEFAULT 'unknown' CHECK(magic_nature IN ('confirmed_yes','confirmed_no','unknown','not_applicable')),
 source_hash TEXT NOT NULL CHECK(length(source_hash)=64),UNIQUE(domain,entity_id)
) STRICT;
CREATE INDEX entity_domain ON catalog_entities(domain,category,admission);
CREATE TABLE entity_facets(
 entity_id TEXT NOT NULL REFERENCES catalog_entities,axis TEXT NOT NULL,concept_id TEXT NOT NULL,
 PRIMARY KEY(entity_id,axis,concept_id),FOREIGN KEY(axis,concept_id) REFERENCES concepts(axis,concept_id)
) STRICT;
CREATE INDEX facet_lookup ON entity_facets(concept_id,entity_id);
CREATE TRIGGER single_facet BEFORE INSERT ON entity_facets WHEN
 (SELECT multiple FROM vocab_axes WHERE axis=NEW.axis)=0 AND
 EXISTS(SELECT 1 FROM entity_facets WHERE entity_id=NEW.entity_id AND axis=NEW.axis)
 BEGIN SELECT RAISE(ABORT,'single-valued axis'); END;
CREATE TRIGGER fixed_facet BEFORE UPDATE ON entity_facets BEGIN SELECT RAISE(ABORT,'immutable facet'); END;
CREATE TABLE entity_parts(
 entity_id TEXT NOT NULL REFERENCES catalog_entities,part_id TEXT NOT NULL,
 role_axis TEXT NOT NULL DEFAULT 'part_role' CHECK(role_axis='part_role'),role_id TEXT NOT NULL,
 material_axis TEXT NOT NULL DEFAULT 'material' CHECK(material_axis='material'),material_id TEXT,
 structural INTEGER NOT NULL CHECK(structural IN (0,1)),
 PRIMARY KEY(entity_id,part_id),FOREIGN KEY(role_axis,role_id) REFERENCES concepts(axis,concept_id),
 FOREIGN KEY(material_axis,material_id) REFERENCES concepts(axis,concept_id)
) STRICT;
CREATE TABLE relation_types(kind TEXT PRIMARY KEY, acyclic INTEGER NOT NULL CHECK(acyclic IN (0,1))) STRICT;
CREATE TABLE entity_relations(
 source TEXT NOT NULL REFERENCES catalog_entities,kind TEXT NOT NULL REFERENCES relation_types,
 target TEXT NOT NULL REFERENCES catalog_entities,PRIMARY KEY(source,kind,target)
) STRICT;
CREATE TRIGGER acyclic_edge BEFORE INSERT ON entity_relations
 WHEN (SELECT acyclic FROM relation_types WHERE kind=NEW.kind)=1 BEGIN
 SELECT RAISE(ABORT,'relation cycle') WHERE EXISTS(
  WITH RECURSIVE reachable(id) AS (SELECT NEW.target UNION SELECT e.target FROM entity_relations e JOIN reachable r ON e.source=r.id WHERE e.kind=NEW.kind)
  SELECT 1 FROM reachable WHERE id=NEW.source
 );
END;
CREATE TRIGGER fixed_edge BEFORE UPDATE ON entity_relations BEGIN SELECT RAISE(ABORT,'immutable relation'); END;
CREATE TABLE mech_monsters(
 entity_id TEXT PRIMARY KEY,domain TEXT NOT NULL DEFAULT 'monster' CHECK(domain='monster'),
 cr REAL NOT NULL CHECK(cr BETWEEN 0 AND 30),ac INTEGER NOT NULL CHECK(ac>0),hp INTEGER NOT NULL CHECK(hp>0),
 walk_ft INTEGER CHECK(walk_ft>=0),swim_ft INTEGER CHECK(swim_ft>=0),fly_ft INTEGER CHECK(fly_ft>=0),
 FOREIGN KEY(domain,entity_id) REFERENCES catalog_entities(domain,entity_id)
) STRICT;
CREATE TABLE mech_equipment(
 entity_id TEXT PRIMARY KEY,domain TEXT NOT NULL CHECK(domain IN ('gear','armor','weapon','magic_item')),
 base_cost_cp INTEGER CHECK(base_cost_cp>=0),weight_lb REAL CHECK(weight_lb>=0),
 base_ac INTEGER CHECK(base_ac>=0),damage_dice TEXT, fixed_damage INTEGER CHECK(fixed_damage>=0),mastery TEXT,
 CHECK(domain='armor' OR base_ac IS NULL),CHECK(domain='weapon' OR (damage_dice IS NULL AND fixed_damage IS NULL AND mastery IS NULL)),
 CHECK(domain<>'weapon' OR ((damage_dice IS NULL)<>(fixed_damage IS NULL))),
 FOREIGN KEY(domain,entity_id) REFERENCES catalog_entities(domain,entity_id)
) STRICT;
CREATE TABLE mech_spells(
 entity_id TEXT PRIMARY KEY,domain TEXT NOT NULL DEFAULT 'spell' CHECK(domain='spell'),
 level INTEGER NOT NULL CHECK(level BETWEEN 0 AND 9),ritual INTEGER NOT NULL CHECK(ritual IN (0,1)),
 concentration INTEGER NOT NULL CHECK(concentration IN (0,1)),casting_time TEXT NOT NULL CHECK(length(casting_time)>0),
 FOREIGN KEY(domain,entity_id) REFERENCES catalog_entities(domain,entity_id)
) STRICT;
CREATE TABLE canonical_reference_books(legacy_key TEXT PRIMARY KEY,category TEXT NOT NULL,source_hash TEXT NOT NULL CHECK(length(source_hash)=64)) STRICT;
CREATE TABLE canonical_key_aliases(
 legacy_key TEXT NOT NULL REFERENCES canonical_reference_books,entity_id TEXT NOT NULL REFERENCES catalog_entities,
 PRIMARY KEY(legacy_key,entity_id)
) STRICT;
-- Offer identity is separate from its target. Actual stock and price remain per merchant in campaign state.
CREATE TABLE trade_offers(offer_id TEXT PRIMARY KEY CHECK(offer_id LIKE 'market:%'),entity_id TEXT REFERENCES mech_equipment) STRICT;
-- Evidence is part of the immutable candidate, bound to the reviewed source entity.
-- Existing pinned files remain valid: these additive tables are built only in new candidates.
CREATE TABLE entity_part_evidence(
 entity_id TEXT NOT NULL,part_id TEXT NOT NULL,
 source_entity_id TEXT NOT NULL REFERENCES catalog_entities,source_hash TEXT NOT NULL CHECK(length(source_hash)=64),
 source_field TEXT NOT NULL CHECK(source_field IN ('descriptionEn','nameEn')),excerpt TEXT NOT NULL,
 provenance_json TEXT NOT NULL CHECK(json_valid(provenance_json)),rationale_json TEXT NOT NULL CHECK(json_valid(rationale_json)),
 PRIMARY KEY(entity_id,part_id),FOREIGN KEY(entity_id,part_id) REFERENCES entity_parts(entity_id,part_id)
) STRICT;
CREATE TABLE entity_relation_evidence(
 source TEXT NOT NULL,kind TEXT NOT NULL,target TEXT NOT NULL,
 source_entity_id TEXT NOT NULL REFERENCES catalog_entities,source_hash TEXT NOT NULL CHECK(length(source_hash)=64),
 source_field TEXT NOT NULL CHECK(source_field IN ('descriptionEn','nameEn')),excerpt TEXT NOT NULL,
 provenance_json TEXT NOT NULL CHECK(json_valid(provenance_json)),rationale_json TEXT NOT NULL CHECK(json_valid(rationale_json)),
 PRIMARY KEY(source,kind,target),FOREIGN KEY(source,kind,target) REFERENCES entity_relations(source,kind,target)
) STRICT;
