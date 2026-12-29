package ai.aetherion.catalog

import ai.aetherion.domain.CampaignSave
import org.flywaydb.core.Flyway
import org.junit.jupiter.api.Assertions.assertEquals
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

internal const val GROWTH_VERSION_SQL = "SELECT max(CAST(version AS INTEGER)) FROM flyway_schema_history"
internal const val GROWTH_VERB_SQL = "SELECT count(*) FROM campaign_verbs WHERE verb='GROWTH'"

internal fun createGrowthPredecessor(path: Path, version: Int = 12): CampaignSave {
    Flyway.configure().dataSource("jdbc:sqlite:${path.toUri()}", null, null).locations("classpath:db/migration")
        .target(version.toString()).cleanDisabled(true).load().migrate()
    val save = sampleSave().copy(stateVersion = 1)
    DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
        connection.configureSafety()
        connection.autoCommit = false
        writeSave(connection, save, null)
        if (version >= 3) appendCampaignEvent(connection, save.campaignId, historyEvent(1, "CREATE"))
        connection.commit()
    }
    return save
}

internal fun appendGrowthAndReopen(path: Path, backups: Path, save: CampaignSave) {
    val next = save.copy(stateVersion = 2, payload = "accepted growth")
    val growth = historyEvent(2, "GROWTH").copy(input = """{"decision":"FIXED"}""")
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        storage.transaction {
            it.save(next, 1)
            it.appendEvent(save.campaignId, growth)
        }
    }
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        assertEquals(next, storage.load(save.campaignId))
        assertEquals(listOf(historyEvent(1, "CREATE"), growth), storage.history(save.campaignId, -1, 2))
    }
}

internal fun assertGrowthPredecessorBackup(path: Path, backups: Path, save: CampaignSave, version: Int = 12) {
    assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, GROWTH_VERSION_SQL))
    assertEquals("1", queryTestText(path, GROWTH_VERB_SQL))
    assertEquals("2", queryTestText(path, SECOND_WIND_VERBS_SQL))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    assertEquals("ok", queryTestText(path, "PRAGMA integrity_check"))
    val backup = Files.list(backups).use { it.toList().single() }
    DriverManager.getConnection("jdbc:sqlite:${backup.toUri()}?mode=ro&immutable=1").use { connection ->
        assertEquals(version.toString(), queryTestText(connection, GROWTH_VERSION_SQL))
        assertEquals(save, loadSave(connection, save.campaignId))
        val history = if (version >= 3) listOf(historyEvent(1, "CREATE")) else emptyList()
        assertEquals(history, readCampaignHistory(connection, save.campaignId, -1, 1))
        if (version >= 3) assertEquals(if (version >= 13) "1" else "0", queryTestText(connection, GROWTH_VERB_SQL))
        if (version >= 3) assertEquals("0", queryTestText(connection, SECOND_WIND_VERBS_SQL))
        assertEquals("0", queryTestText(connection, "SELECT count(*) FROM pragma_foreign_key_check"))
        assertEquals("ok", queryTestText(connection, "PRAGMA integrity_check"))
    }
}
