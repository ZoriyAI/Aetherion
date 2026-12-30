package ai.aetherion.catalog

import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.SaveMigration
import ai.aetherion.domain.StorageFailure
import java.sql.Connection

internal fun applySaveMigrations(original: CampaignSave, migrations: List<SaveMigration>): CampaignSave {
    require(migrations.isNotEmpty()) { "A save migration must be explicit" }
    return migrations.fold(original) { save, migration ->
        if (save.saveSchemaVersion != migration.fromVersion || migration.toVersion != migration.fromVersion + 1) {
            throw StorageFailure.Integrity("Save migrations must be contiguous forward steps")
        }
        val upgraded = migration.migrate(save)
        if (upgraded.campaignId != original.campaignId ||
            upgraded.pin != original.pin ||
            upgraded.stateVersion != original.stateVersion ||
            upgraded.saveSchemaVersion != migration.toVersion
        ) {
            throw StorageFailure.Integrity("Save migration changed protected identity or version")
        }
        upgraded
    }
}

internal fun recordSaveMigrations(connection: Connection, id: CampaignId, migrations: List<SaveMigration>, receipt: BackupReceipt) {
    connection.prepareStatement(
        "INSERT INTO save_migration_audit (campaign_id, from_version, to_version, backup_sha256, backup_path) " +
            "VALUES (?, ?, ?, ?, ?)",
    ).use { query ->
        migrations.forEach { migration ->
            query.setString(1, id.raw)
            query.setInt(2, migration.fromVersion)
            query.setInt(3, migration.toVersion)
            query.setString(4, receipt.sha256.raw)
            query.setString(5, receipt.path.toAbsolutePath().toString())
            query.addBatch()
        }
        query.executeBatch()
    }
}
