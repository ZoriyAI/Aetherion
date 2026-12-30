package ai.aetherion.catalog

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.ObjectVersion
import ai.aetherion.domain.StorageFailure
import java.sql.Connection
import java.sql.ResultSet

internal fun readCampaignHistory(connection: Connection, id: CampaignId, after: Long, through: Long): List<CampaignEvent> {
    require(after >= -1 && through >= after) { "Invalid history revision range" }
    if (!hasCampaignHistory(connection)) return emptyList()
    return connection.prepareStatement(
        "SELECT * FROM campaign_event_trail WHERE campaign_id = ? AND revision > ? AND revision <= ? ORDER BY revision",
    ).use { query ->
        query.setString(1, id.raw)
        query.setLong(2, after)
        query.setLong(3, through)
        query.executeQuery().use { rows ->
            buildList {
                while (rows.next()) {
                    val revision = rows.getLong("revision")
                    add(
                        CampaignEvent(
                            revision,
                            rows.getString("operation"),
                            rows.getString("seat"),
                            rows.getString("verb"),
                            rows.getString("input"),
                            rows.getString("delta"),
                            readEventObjects(connection, id, revision),
                        ),
                    )
                }
            }
        }
    }
}

private fun readEventObjects(connection: Connection, id: CampaignId, revision: Long): List<ObjectVersion> = connection.prepareStatement(
    "SELECT object_key, kind, basis, parent_key, state FROM campaign_object_trail " +
        "WHERE campaign_id = ? AND revision = ? ORDER BY ordinal",
).use { query ->
    query.setString(1, id.raw)
    query.setLong(2, revision)
    query.executeQuery().use { rows ->
        buildList {
            while (rows.next()) {
                add(
                    ObjectVersion(
                        rows.getString("object_key"),
                        rows.getString("kind"),
                        rows.getString("basis"),
                        rows.getString("parent_key"),
                        rows.getString("state"),
                    ),
                )
            }
        }
    }
}

internal fun appendCampaignEvent(connection: Connection, id: CampaignId, event: CampaignEvent) {
    val save = loadSave(connection, id) ?: throw StorageFailure.Conflict("Campaign does not exist")
    val previous = latestEventRevision(connection, id)
    validateEventOrder(save.stateVersion, previous, event)
    checkOperationAvailable(connection, id, event.operation)
    val identities = if (event.objects.isEmpty()) emptyMap() else readObjectIdentities(connection, id, event.objects)
    validateObjectChanges(identities, event.objects)
    insertCampaignEvent(connection, id, event)
    insertObjectVersions(connection, id, event, identities.keys)
}

private fun latestEventRevision(connection: Connection, id: CampaignId): Long? = connection.prepareStatement(
    "SELECT max(e.revision) FROM campaign_events e JOIN campaign_identity g USING(game_pk) WHERE g.campaign_id = ?",
).use { query ->
    query.setString(1, id.raw)
    query.executeQuery().use { rows ->
        readLatestRevision(rows)
    }
}

private fun checkOperationAvailable(connection: Connection, id: CampaignId, operation: String) {
    val exists = connection.prepareStatement(
        "SELECT 1 FROM campaign_events e JOIN campaign_identity g USING(game_pk) WHERE g.campaign_id = ? AND e.operation = ?",
    ).use { query ->
        query.setString(1, id.raw)
        query.setString(2, operation)
        query.executeQuery().use { it.next() }
    }
    if (exists) throw StorageFailure.Conflict("Campaign operation is already recorded")
}

private fun insertCampaignEvent(connection: Connection, id: CampaignId, event: CampaignEvent) {
    connection.prepareStatement(
        "INSERT INTO campaign_identity(campaign_id, initial_revision) VALUES (?, ?) ON CONFLICT(campaign_id) DO NOTHING",
    ).use { query ->
        query.setString(1, id.raw)
        query.setLong(2, event.revision)
        query.executeUpdate()
    }
    connection.prepareStatement(
        "INSERT INTO campaign_events(game_pk, revision, operation, seat_pk, verb_pk, input, delta) " +
            "SELECT game_pk, ?, ?, (SELECT seat_pk FROM campaign_seats WHERE seat = ?), " +
            "(SELECT verb_pk FROM campaign_verbs WHERE verb = ?), ?, ? FROM campaign_identity WHERE campaign_id = ?",
    ).use { query ->
        query.setLong(1, event.revision)
        query.setString(2, event.operation)
        query.setString(3, event.seat)
        query.setString(4, event.verb)
        query.setString(5, event.input)
        query.setString(6, event.delta)
        query.setString(7, id.raw)
        query.executeUpdate()
    }
}

private fun readObjectIdentities(connection: Connection, id: CampaignId, changes: List<ObjectVersion>): Map<String, ObjectVersion> {
    val keys = changes.flatMap { listOfNotNull(it.key, it.parent) }.distinct()
    val parameters = keys.joinToString(",") { "?" }
    return connection.prepareStatement(
        "SELECT o.object_key, k.kind, b.basis, p.object_key AS parent_key FROM campaign_objects o " +
            "JOIN campaign_identity g USING(game_pk) JOIN campaign_object_kinds k USING(kind_pk) " +
            "LEFT JOIN campaign_object_bases b USING(basis_pk) LEFT JOIN campaign_objects p ON p.object_pk = o.parent_object_pk " +
            "WHERE g.campaign_id = ? AND o.object_key IN ($parameters)",
    ).use { query ->
        query.setString(1, id.raw)
        keys.forEachIndexed { index, key -> query.setString(index + 2, key) }
        query.executeQuery().use { readIdentities(it) }
    }
}

private fun readIdentities(rows: ResultSet): Map<String, ObjectVersion> = buildMap {
    while (rows.next()) {
        val key = rows.getString("object_key")
        put(key, ObjectVersion(key, rows.getString("kind"), rows.getString("basis"), rows.getString("parent_key"), null))
    }
}

internal fun readGameId(connection: Connection, id: CampaignId): String? = connection.prepareStatement(
    "SELECT game_id FROM campaign_identity WHERE campaign_id = ?",
).use { query ->
    query.setString(1, id.raw)
    query.executeQuery().use { readGameIdentity(it) }
}

private fun readLatestRevision(rows: ResultSet): Long? {
    rows.next()
    val revision = rows.getLong(1)
    return if (rows.wasNull()) null else revision
}

private fun readGameIdentity(rows: ResultSet): String? = if (rows.next()) rows.getString(1) else null
