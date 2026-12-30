package ai.aetherion.catalog

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import java.nio.file.Files
import java.nio.file.Path
import java.sql.Connection
import java.sql.DriverManager

data class ArchiveStamp(val revision: Long, val sessionId: String, val createdAt: String)

data class CampaignArchive(val gameId: String, val save: CampaignSave, val events: List<CampaignEvent>, val stamps: List<ArchiveStamp>)

/** One consistent reader snapshot, including committed WAL rows. Never opens the migration/write path. */
fun readCampaignArchive(path: Path, id: CampaignId): CampaignArchive {
    require(Files.isRegularFile(path) && Files.size(path) > 0L)
    return storageOperation("campaign.archive") {
        DriverManager.getConnection("jdbc:sqlite:${path.toRealPath().toUri()}?mode=ro").use { connection ->
            connection.configureSafety()
            connection.createStatement().use { it.execute("PRAGMA query_only = ON") }
            connection.autoCommit = false
            require(hasCampaignHistory(connection)) { "This save has no event history" }
            val save = requireNotNull(loadSave(connection, id))
            val gameId = requireNotNull(readGameId(connection, id))
            val events = readCampaignHistory(connection, id, -1L, Long.MAX_VALUE)
            val stamps = readArchiveStamps(connection, id, gameId)
            require(events.isNotEmpty() && events.last().revision == save.stateVersion)
            require(stamps.map { it.revision } == events.map { it.revision })
            CampaignArchive(gameId, save, events, stamps)
        }
    }
}

private fun readArchiveStamps(connection: Connection, id: CampaignId, gameId: String): List<ArchiveStamp> = connection.prepareStatement(
    "SELECT revision, session_id, created_at FROM campaign_event_trail WHERE campaign_id = ? AND game_id = ? ORDER BY revision",
).use { statement ->
    statement.setString(1, id.raw)
    statement.setString(2, gameId)
    statement.executeQuery().use { rows ->
        buildList {
            while (rows.next()) add(ArchiveStamp(rows.getLong(1), rows.getString(2), rows.getString(3)))
        }
    }
}
