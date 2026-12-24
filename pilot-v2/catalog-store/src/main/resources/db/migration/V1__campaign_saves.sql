CREATE TABLE campaign_catalog_pins (
    campaign_id TEXT PRIMARY KEY,
    catalog_snapshot_sha256 TEXT NOT NULL CHECK(length(catalog_snapshot_sha256) = 64),
    registry_sha256 TEXT NOT NULL CHECK(length(registry_sha256) = 64),
    UNIQUE(campaign_id, catalog_snapshot_sha256, registry_sha256)
) STRICT;
CREATE TRIGGER immutable_catalog_pin BEFORE DELETE ON campaign_catalog_pins
BEGIN SELECT RAISE(ABORT, 'immutable catalog pin'); END;
CREATE TRIGGER immutable_catalog_pin_update BEFORE UPDATE ON campaign_catalog_pins
BEGIN SELECT RAISE(ABORT, 'immutable catalog pin'); END;
CREATE TABLE campaign_saves (
    campaign_id TEXT PRIMARY KEY,
    save_schema_version INTEGER NOT NULL CHECK(save_schema_version > 0),
    engine_version TEXT NOT NULL,
    catalog_snapshot_sha256 TEXT NOT NULL,
    registry_sha256 TEXT NOT NULL,
    state_version INTEGER NOT NULL CHECK(state_version >= 0),
    payload TEXT NOT NULL,
    FOREIGN KEY(campaign_id, catalog_snapshot_sha256, registry_sha256)
        REFERENCES campaign_catalog_pins(campaign_id, catalog_snapshot_sha256, registry_sha256)
) STRICT;
