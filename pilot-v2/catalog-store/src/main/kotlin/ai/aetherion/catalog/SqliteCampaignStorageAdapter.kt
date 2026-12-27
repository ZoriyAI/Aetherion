package ai.aetherion.catalog

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.CampaignTransaction
import ai.aetherion.domain.SaveMigration
import ai.aetherion.domain.StorageFailure
import java.nio.file.Path

class SqliteCampaignStorageAdapter(private val path: Path, private val backupDirectory: Path) :
    CampaignStoragePort,
    AutoCloseable {
    private var connection = openSaves(path, backupDirectory)
    private var historyMigrationPending = !hasCampaignPlaceReportHistory(connection)

    @Synchronized
    override fun gameId(id: CampaignId): String? = storageOperation("saves.gameId") {
        if (hasCampaignHistory(connection)) readGameId(connection, id) else null
    }

    @Synchronized
    override fun load(id: CampaignId): CampaignSave? = storageOperation("saves.load") { loadSave(connection, id) }

    @Synchronized
    override fun save(save: CampaignSave, expectedVersion: Long?) {
        transaction { it.save(save, expectedVersion) }
    }

    @Synchronized
    override fun appendEvent(id: CampaignId, event: CampaignEvent) {
        transaction { it.appendEvent(id, event) }
    }

    @Synchronized
    override fun history(id: CampaignId, after: Long, through: Long): List<CampaignEvent> =
        storageOperation("saves.history") { readCampaignHistory(connection, id, after, through) }

    @Synchronized
    override fun <T> transaction(action: (CampaignTransaction) -> T): T = storageOperation("saves.transaction") {
        check(connection.autoCommit) { "Nested save transactions are not supported" }
        connection.autoCommit = false
        val session = JdbcCampaignTransaction(connection) { prepareWriteConnection() }
        try {
            val result = action(session)
            connection.commit()
            result
        } catch (failure: Throwable) {
            if (!connection.autoCommit) connection.rollback()
            throw failure
        } finally {
            session.finish()
            connection.autoCommit = true
        }
    }

    private fun prepareWriteConnection(): java.sql.Connection {
        if (historyMigrationPending) {
            connection.rollback()
            connection.autoCommit = true
            val previous = connection
            connection = openSaves(path, backupDirectory, deferHistory = false)
            previous.close()
            historyMigrationPending = false
            connection.autoCommit = false
        }
        return connection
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
            prepareWriteConnection()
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
