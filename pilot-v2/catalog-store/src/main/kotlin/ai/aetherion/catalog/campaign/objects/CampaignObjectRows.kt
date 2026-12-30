package ai.aetherion.catalog

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.ObjectVersion
import java.sql.Connection

internal fun insertObjectVersions(connection: Connection, id: CampaignId, event: CampaignEvent, known: Set<String>) {
    val added = event.objects.filter { it.key !in known }.associateBy { it.key }
    val inserted = known.toMutableSet()
    added.values.forEach { insertParentFirst(connection, id, event.revision, it, added, inserted) }
    event.objects.forEachIndexed { index, obj -> insertObjectVersion(connection, id, event.revision, index, obj) }
}

private fun insertParentFirst(
    connection: Connection,
    id: CampaignId,
    revision: Long,
    obj: ObjectVersion,
    added: Map<String, ObjectVersion>,
    inserted: MutableSet<String>,
) {
    if (obj.key in inserted) return
    obj.parent?.let { added[it] }?.let { insertParentFirst(connection, id, revision, it, added, inserted) }
    insertObjectIdentity(connection, id, revision, obj)
    inserted.add(obj.key)
}

private fun insertObjectIdentity(connection: Connection, id: CampaignId, revision: Long, obj: ObjectVersion) {
    obj.basis?.let { basis ->
        connection.prepareStatement("INSERT INTO campaign_object_bases(basis) VALUES (?) ON CONFLICT(basis) DO NOTHING").use { query ->
            query.setString(1, basis)
            query.executeUpdate()
        }
    }
    connection.prepareStatement(
        "INSERT INTO campaign_objects(game_pk, object_key, kind_pk, basis_pk, parent_object_pk, first_event_pk) " +
            "SELECT game_pk, ?, (SELECT kind_pk FROM campaign_object_kinds WHERE kind = ?), " +
            "(SELECT basis_pk FROM campaign_object_bases WHERE basis = ?), " +
            "(SELECT object_pk FROM campaign_objects p WHERE p.game_pk = g.game_pk AND p.object_key = ?), " +
            "(SELECT event_pk FROM campaign_events e WHERE e.game_pk = g.game_pk AND e.revision = ?) " +
            "FROM campaign_identity g WHERE campaign_id = ?",
    ).use { query ->
        query.setString(1, obj.key)
        query.setString(2, obj.kind)
        query.setString(3, obj.basis)
        query.setString(4, obj.parent)
        query.setLong(5, revision)
        query.setString(6, id.raw)
        query.executeUpdate()
    }
}

private fun insertObjectVersion(connection: Connection, id: CampaignId, revision: Long, ordinal: Int, obj: ObjectVersion) {
    connection.prepareStatement(
        "INSERT INTO campaign_object_versions(object_pk, event_pk, ordinal, state, previous_version_pk) " +
            "SELECT o.object_pk, e.event_pk, ?, ?, " +
            "(SELECT version_pk FROM campaign_object_versions v WHERE v.object_pk = o.object_pk ORDER BY version_pk DESC LIMIT 1) " +
            "FROM campaign_objects o JOIN campaign_identity g USING(game_pk) " +
            "JOIN campaign_events e ON e.game_pk = g.game_pk AND e.revision = ? WHERE g.campaign_id = ? AND o.object_key = ?",
    ).use { query ->
        query.setInt(1, ordinal)
        query.setString(2, obj.state)
        query.setLong(3, revision)
        query.setString(4, id.raw)
        query.setString(5, obj.key)
        query.executeUpdate()
    }
}
