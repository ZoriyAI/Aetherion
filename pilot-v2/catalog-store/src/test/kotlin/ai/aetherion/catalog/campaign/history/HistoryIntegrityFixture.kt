package ai.aetherion.catalog

import ai.aetherion.domain.ObjectVersion
import java.nio.file.Files
import java.sql.Connection
import java.sql.DriverManager

internal fun withIntegrityConnection(action: (Connection) -> Unit) {
    val path = Files.createTempDirectory("aetherion-history-v6-").resolve("save.sqlite")
    val save = sampleSave().copy(stateVersion = 1)
    SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
        storage.transaction {
            it.save(save)
            it.appendEvent(save.campaignId, historyEvent(1, "CREATE", objects = listOf(ObjectVersion("clock", "CLOCK", null, null, "{}"))))
        }
    }
    DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
        connection.configureSafety()
        connection.autoCommit = false
        connection.createStatement().use { it.executeUpdate("UPDATE campaign_saves SET state_version=2") }
        try {
            action(connection)
        } finally {
            connection.rollback()
        }
    }
}

internal fun insertIntegrityEvent(
    connection: Connection,
    input: String = "{}",
    delta: String = "{}",
    timestamp: String = "2026-12-27T00:00:00.123Z",
) {
    connection.prepareStatement(
        "INSERT INTO campaign_events(game_pk,revision,operation,seat_pk,verb_pk,input,delta,created_at) " +
            "SELECT game_pk,2,'operation-2',1,(SELECT verb_pk FROM campaign_verbs WHERE verb='SPEAK'),?,?,? FROM campaign_identity",
    ).use {
        it.setString(1, input)
        it.setString(2, delta)
        it.setString(3, timestamp)
        it.executeUpdate()
    }
}

internal fun insertIntegrityVersion(connection: Connection, state: String?) {
    connection.prepareStatement(
        "INSERT INTO campaign_object_versions(object_pk,event_pk,previous_version_pk,ordinal,state) " +
            "SELECT object_pk,(SELECT max(event_pk) FROM campaign_events),version_pk,0,? FROM campaign_object_versions",
    ).use {
        it.setString(1, state)
        it.executeUpdate()
    }
}
