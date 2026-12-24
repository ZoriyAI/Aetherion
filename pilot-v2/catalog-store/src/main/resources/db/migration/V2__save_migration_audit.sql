CREATE TABLE save_migration_audit (
    sequence INTEGER PRIMARY KEY,
    campaign_id TEXT NOT NULL REFERENCES campaign_saves(campaign_id),
    from_version INTEGER NOT NULL,
    to_version INTEGER NOT NULL CHECK(to_version = from_version + 1),
    backup_sha256 TEXT NOT NULL CHECK(length(backup_sha256) = 64),
    backup_path TEXT NOT NULL
) STRICT;
