package ai.aetherion.catalog

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.sql.Connection
import java.sql.DriverManager
import java.sql.SQLException

class CampaignJourneySqlTest {
    @Test
    fun `SQL rejects invalid route types ranges same-place wrong-parent and unconfirmed evidence`() = withJourneyCampaign { path, _ ->
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
            c.configureSafety()
            listOf(
                """{"to":"place:next","feet":"600"}""", """{"to":"place:next","feet":600.0}""",
                """{"to":"place:next","feet":0}""", """{"to":"place:next","feet":301}""",
                """{"to":"place:next","feet":3300}""", """{"to":"place:origin","feet":600}""",
                """{"to":"hero:p1","feet":600}""", """{"to":"missing","feet":600}""",
                """{"to":"place:next","feet":600,"extra":true}""",
                """{"to":"place:next","feet":600,"feet":900}""",
            ).forEach { state -> rejectJourneyVersion(c, "ROUTE", "place:origin", state) }
            rejectJourneyVersion(c, "ROUTE", "hero:p1", journeyRoute().state!!)
            rejectJourneyVersion(c, "ROUTE", "place:origin", journeyRoute().state!!, "SPEAK")
        }
    }

    @Test
    fun `SQL rejects invalid aid types recipients words helper place and absent history`() = withJourneyCampaign { path, _ ->
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
            c.configureSafety()
            listOf(
                """{"helper":"resident:opening","place":"place:origin","words":"help"}""",
                """{"helper":"missing","place":"place:origin","words":"help"}""",
                """{"helper":null,"place":"place:origin","words":"help"}""",
                """{"helper":"hero:p1","place":"place:next","words":"help"}""",
                """{"helper":"hero:p1","place":"hero:p1","words":"help"}""",
                """{"helper":"hero:p1","place":"missing","words":"help"}""",
                """{"helper":"hero:p1","place":"place:origin","words":" "}""",
                """{"helper":"hero:p1","place":"place:origin","words":4}""",
                """{"helper":"hero:p1","place":"place:origin"}""",
                """{"helper":"hero:p1","place":"place:origin","words":"help","extra":true}""",
            ).forEach { state -> rejectJourneyVersion(c, "AID", "resident:opening", state) }
            rejectJourneyVersion(c, "AID", "hero:p1", journeyAid().state!!)
            rejectJourneyVersion(c, "AID", "resident:opening", journeyAid().state!!, "SPEAK")
        }
    }

    @Test
    fun `SQL projection guards reject foreign game forged values and later versions`() = withJourneyCampaign { path, storage ->
        val right = sampleSave("right").copy(stateVersion = 1)
        storage.transaction {
            it.save(right)
            it.appendEvent(right.campaignId, historyEvent(1, "CREATE", objects = journeyObjects()))
        }
        appendJourney(storage, 2, listOf(journeyRoute(), journeyAid()))
        appendJourney(storage, 3, listOf(journeyRoute(), journeyAid()))
        DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { c ->
            c.configureSafety()
            val foreign = "(SELECT object_pk FROM campaign_object_trail WHERE campaign_id='right' AND object_key="
            val sqls = listOf(
                "INSERT INTO campaign_routes SELECT version_pk,to_object_pk,900 FROM campaign_routes",
                "INSERT INTO campaign_routes SELECT version_pk,$foreign'place:next'),feet FROM campaign_routes",
                "INSERT INTO campaign_routes SELECT t.version_pk,r.to_object_pk,r.feet FROM campaign_object_trail t JOIN campaign_route_trail r USING(object_pk) WHERE t.revision=3",
                "INSERT INTO campaign_aids SELECT version_pk,$foreign'hero:p1'),place_object_pk FROM campaign_aids",
                "INSERT INTO campaign_aids SELECT version_pk,helper_object_pk,$foreign'place:origin') FROM campaign_aids",
                "INSERT INTO campaign_aids SELECT t.version_pk,a.helper_object_pk,a.place_object_pk FROM campaign_object_trail t JOIN campaign_aid_trail a USING(object_pk) WHERE t.revision=3",
                "INSERT INTO campaign_hero_places SELECT version_pk,$foreign'place:origin') FROM campaign_hero_places",
            )
            sqls.forEach { sql -> assertThrows(SQLException::class.java) { c.createStatement().use { it.executeUpdate(sql) } } }
            listOf("campaign_routes", "campaign_aids", "campaign_hero_places").forEach { table ->
                listOf(
                    "UPDATE $table SET version_pk=version_pk",
                    "DELETE FROM $table",
                    "INSERT OR REPLACE INTO $table SELECT * FROM $table",
                ).forEach { sql ->
                    assertThrows(SQLException::class.java) { c.createStatement().use { it.executeUpdate(sql) } }
                }
            }
            assertEquals("0", queryTestText(c, "SELECT count(*) FROM pragma_foreign_key_check"))
        }
    }
}

private fun rejectJourneyVersion(c: Connection, kind: String, parent: String, state: String, verb: String = "CONFIRM") {
    c.autoCommit = false
    try {
        prepareRejectedJourney(c, kind, parent, verb)
        val failure = assertThrows(SQLException::class.java) {
            c.prepareStatement(
                "INSERT INTO campaign_object_versions(object_pk,event_pk,ordinal,state) " +
                    "SELECT object_pk,first_event_pk,0,? FROM campaign_objects WHERE object_key='new-object'",
            ).use {
                it.setString(1, state)
                it.executeUpdate()
            }
        }
        assertTrue(
            failure.message.orEmpty().contains("route must match") ||
                failure.message.orEmpty().contains("aid must match") ||
                failure.message.orEmpty().contains("CHECK constraint failed: feet"),
            failure.message,
        )
    } finally {
        c.rollback()
        c.autoCommit = true
    }
}

private fun prepareRejectedJourney(c: Connection, kind: String, parent: String, verb: String) {
    c.createStatement().use {
        it.executeUpdate("UPDATE campaign_saves SET state_version=2")
        it.executeUpdate(
            "INSERT INTO campaign_events(game_pk,revision,operation,seat_pk,verb_pk,input,delta) " +
                "SELECT game_pk,2,'operation-2',1,(SELECT verb_pk FROM campaign_verbs WHERE verb='$verb'),'{}','{}' FROM campaign_identity",
        )
        it.executeUpdate(
            "INSERT INTO campaign_objects(game_pk,object_key,kind_pk,parent_object_pk,first_event_pk) " +
                "SELECT game_pk,'new-object',(SELECT kind_pk FROM campaign_object_kinds WHERE kind='$kind')," +
                "(SELECT object_pk FROM campaign_objects WHERE object_key='$parent'),(SELECT max(event_pk) FROM campaign_events) FROM campaign_identity",
        )
    }
}
