package ai.aetherion.catalog

import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.CampaignTransaction
import ai.aetherion.domain.SaveMigration
import ai.aetherion.domain.StorageFailure
import java.nio.file.Path

class SqliteCampaignStorageAdapter(path: Path, private val backupDirectory: Path) :
    CampaignStoragePort,
    AutoCloseable {
    private val connection = openSaves(path, backupDirectory)

    @Synchronized
    override fun load(id: CampaignId): CampaignSave? = storageOperation("saves.load") { loadSave(connection, id) }

    @Synchronized
    override fun save(save: CampaignSave, expectedVersion: Long?) {
        transaction { it.save(save, expectedVersion) }
    }

    @Synchronized
    override fun <T> transaction(action: (CampaignTransaction) -> T): T = storageOperation("saves.transaction") {
        check(connection.autoCommit) { "Nested save transactions are not supported" }
        connection.autoCommit = false
        val session = JdbcCampaignTransaction(connection)
        try {
            val result = action(session)
            connection.commit()
            result
        } catch (failure: Throwable) {
            connection.rollback()
            throw failure
        } finally {
            session.finish()
            connection.autoCommit = true
        }
    }

    @Synchronized
    fun backup(): BackupReceipt = storageOperation("saves.backup") {
        check(connection.autoCommit) { "Cannot back up inside a save transaction" }
        backupDatabase(connection, backupDirectory)
    }

    @Synchronized
    fun migrateSave(id: CampaignId, migrations: List<SaveMigration>): BackupReceipt {
        val original = load(id) ?: throw StorageFailure.Conflict("Campaign does not exist")
        val receipt = backup()
        val upgraded = applySaveMigrations(original, migrations)
        transaction {
            val current = loadSave(connection, id)
            if (current != original) throw StorageFailure.Conflict("Campaign changed before migration")
            updateSave(connection, upgraded, original.stateVersion)
            recordSaveMigrations(connection, id, migrations, receipt)
        }
        return receipt
    }

    @Synchronized
    override fun close() = storageOperation("saves.close") { connection.close() }
}
