package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class DirectorToolsTest : CombatFixture() {
    private val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
    private val profile = RoleKnowledgeConfig(gm = true, gmTools = true, open5e = true)
    private val choose = StoryPort { _, _ -> """{"request":"OPEN5E:EQUIPMENT"}""" }

    private fun scene() = trialJson.readTree(
        """{"gmReferences":{"cards":[{"id":"weapon:dagger"}]},"private":"PRIVATE","current":{"words":"Кинжал?"}}""",
    ) as ObjectNode

    @Test
    fun indexCorroboratesOnlyIdsVisibleToTheCaller() {
        val data = scene()
        val tools = DirectorTools(catalog, file, profile) { provider, section, ids ->
            assertEquals("OPEN5E", provider)
            assertEquals("EQUIPMENT", section)
            assertEquals(listOf("weapon:dagger"), ids)
            listOf("weapon:dagger", "weapon:longsword", "override")
        }
        tools.consult(StoryRole.GM, data) { role, query ->
            assertFalse("PRIVATE" in query)
            assertEquals(listOf("OPEN5E:EQUIPMENT", "SKIP"), trialJson.readTree(query)["knowledgeMenu"].map { it.asText() })
            choose.propose(role, query)
        }
        val observed = data.required("toolObservation")
        assertEquals("OK", observed["status"].asText())
        assertEquals(listOf("weapon:dagger"), observed["result"]["identityCandidatesOnly"].map { it.asText() })
        assertEquals("LOCAL_ONLY", observed["result"]["authority"].asText())
    }

    @Test
    fun malformedForeignAndFailedRequestsDoNotBecomeFactsOrRetry() {
        var calls = 0
        val tools = DirectorTools(catalog, file, profile) { _, _, _ ->
            calls++
            error("private transport failure")
        }
        for (bad in listOf("{", """{"request":"DND5E_API:SPELLS"}""", """{"request":"OPEN5E:EQUIPMENT","url":"x"}""")) {
            val data = scene()
            tools.consult(StoryRole.GM, data) { _, _ -> bad }
            assertEquals("INVALID", data["toolObservation"]["status"].asText())
        }
        assertEquals(0, calls)
        val data = scene()
        tools.consult(StoryRole.GM, data, choose)
        assertEquals(1, calls)
        assertEquals("UNAVAILABLE", data["toolObservation"]["status"].asText())
        assertFalse("private transport" in data.toString())
        assertFalse(data["toolObservation"].has("result"))
    }

    @Test
    fun regenerationAndUnconfiguredRolesSkipThePlannerAndEmptyMatchesAreUnknown() {
        val tools = DirectorTools(catalog, file, profile) { _, _, _ -> emptyList() }
        val data = scene()
        val disabled = StoryPort { _, _ -> error("unexpected planning call") }
        StoryRole.entries.filterNot { it == StoryRole.GM }.forEach { tools.consult(it, data, disabled) }
        tools.consult(StoryRole.GM, scene().put("validationError", "retry"), disabled)
        assertFalse(data.has("toolObservation"))
        tools.consult(StoryRole.GM, data, choose)
        assertTrue(data.has("toolObservation"))
        assertEquals("UNKNOWN", data["toolObservation"]["status"].asText())
        assertFalse(data["toolObservation"].has("result"))
    }
}
