package ai.aetherion.catalog

import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import java.sql.Connection
import java.sql.SQLException

internal fun rejectReportSql(
    connection: Connection,
    state: String,
    parent: String = "resident:opening",
    verb: String = "CONFIRM",
    key: String = "report:operation-2",
    worldMinute: Long? = null,
) {
    connection.autoCommit = false
    try {
        prepareReportSql(connection, parent, verb, key, worldMinute)
        val failure = assertThrows(SQLException::class.java) { insertReportSql(connection, state) }
        assertTrue(
            failure.message.orEmpty().contains("place report must match") ||
                failure.message.orEmpty().contains("NOT NULL constraint failed") ||
                failure.message.orEmpty().contains("cannot store") ||
                failure.message.orEmpty().contains("object version state must be a JSON object"),
            failure.message,
        )
    } finally {
        connection.rollback()
        connection.autoCommit = true
    }
}

internal fun prepareReportSql(connection: Connection, parent: String, verb: String, key: String, worldMinute: Long?) {
    connection.createStatement().use {
        it.executeUpdate("UPDATE campaign_saves SET state_version=2 WHERE campaign_id='contract-campaign'")
        it.executeUpdate(
            "INSERT INTO campaign_events(game_pk,revision,operation,seat_pk,verb_pk,input,delta) " +
                "SELECT game_pk,2,'operation-2',1,(SELECT verb_pk FROM campaign_verbs WHERE verb='$verb'),'{}'," +
                "'${worldMinute?.let { minute -> "{\"worldMinute\":$minute}" } ?: "{}"}' " +
                "FROM campaign_identity WHERE campaign_id='contract-campaign'",
        )
    }
    connection.prepareStatement(
        "INSERT INTO campaign_objects(game_pk,object_key,kind_pk,parent_object_pk,first_event_pk) " +
            "SELECT g.game_pk,?,(SELECT kind_pk FROM campaign_object_kinds WHERE kind='PLACE_REPORT')," +
            "(SELECT object_pk FROM campaign_objects WHERE object_key=? AND game_pk=g.game_pk)," +
            "(SELECT event_pk FROM campaign_events WHERE revision=2 AND game_pk=g.game_pk) " +
            "FROM campaign_identity g WHERE campaign_id='contract-campaign'",
    ).use {
        it.setString(1, key)
        it.setString(2, parent)
        it.executeUpdate()
    }
}

internal fun insertReportSql(connection: Connection, state: String) {
    connection.prepareStatement(
        "INSERT INTO campaign_object_versions(object_pk,event_pk,ordinal,state) " +
            "SELECT object_pk,first_event_pk,0,? FROM campaign_objects o " +
            "JOIN campaign_identity g USING(game_pk) JOIN campaign_object_kinds k USING(kind_pk) " +
            "WHERE g.campaign_id='contract-campaign' AND k.kind='PLACE_REPORT'",
    ).use {
        it.setString(1, state)
        it.executeUpdate()
    }
}
