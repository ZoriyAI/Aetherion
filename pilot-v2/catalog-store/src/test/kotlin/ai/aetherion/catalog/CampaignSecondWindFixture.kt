package ai.aetherion.catalog

import ai.aetherion.domain.CampaignSave
import org.junit.jupiter.api.Assertions.assertEquals
import java.nio.file.Files
import java.nio.file.Path
import java.sql.DriverManager

internal const val SECOND_WIND_VERBS_SQL =
    "SELECT count(*) FROM campaign_verbs WHERE verb IN ('SECOND_WIND','TACTICAL_MIND')"

internal fun appendSecondWindAndMind(path: Path, backups: Path, save: CampaignSave) {
    val wind = historyEvent(2, "SECOND_WIND")
    val mind = historyEvent(3, "TACTICAL_MIND").copy(input = """{"use":true}""")
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        storage.transaction {
            it.save(save.copy(stateVersion = 2, payload = "accepted wind"), 1)
            it.appendEvent(save.campaignId, wind)
        }
        storage.transaction {
            it.save(save.copy(stateVersion = 3, payload = "accepted mind"), 2)
            it.appendEvent(save.campaignId, mind)
        }
    }
    SqliteCampaignStorageAdapter(path, backups).use { storage ->
        assertEquals(save.copy(stateVersion = 3, payload = "accepted mind"), storage.load(save.campaignId))
        assertEquals(listOf(historyEvent(1, "CREATE"), wind, mind), storage.history(save.campaignId, -1, 3))
    }
}

internal fun assertSecondWindUpgrade(path: Path, backups: Path, save: CampaignSave) {
    assertEquals(SAVE_SCHEMA_VERSION.toString(), queryTestText(path, GROWTH_VERSION_SQL))
    assertEquals("2", queryTestText(path, SECOND_WIND_VERBS_SQL))
    assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_sessions"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_objects"))
    assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    assertEquals("ok", queryTestText(path, "PRAGMA integrity_check"))
    val backup = Files.list(backups).use { it.toList().single() }
    DriverManager.getConnection("jdbc:sqlite:${backup.toUri()}?mode=ro&immutable=1").use { connection ->
        assertEquals("13", queryTestText(connection, GROWTH_VERSION_SQL))
        assertEquals("0", queryTestText(connection, SECOND_WIND_VERBS_SQL))
        assertEquals(save, loadSave(connection, save.campaignId))
        assertEquals(listOf(historyEvent(1, "CREATE")), readCampaignHistory(connection, save.campaignId, -1, 1))
        assertEquals("0", queryTestText(connection, "SELECT count(*) FROM pragma_foreign_key_check"))
        assertEquals("ok", queryTestText(connection, "PRAGMA integrity_check"))
    }
}
