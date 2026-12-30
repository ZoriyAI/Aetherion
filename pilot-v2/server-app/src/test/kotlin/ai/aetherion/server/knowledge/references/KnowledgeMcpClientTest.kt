package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class KnowledgeMcpClientTest : CombatFixture() {
    private val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
    private val client by lazy { KnowledgeMcpClient(catalog, file) }

    @Test
    fun threeRealCatalogQueriesReturnPinnedEvidenceThroughMcp() {
        val queries = listOf(
            """
            {"filter":{"all":[
                {"field":"category","code":"armor:medium"},
                {"field":"stealth_disadvantage","code":"false"},
                {"field":"base_ac","min":13,"max":14},
                {"field":"base_cost_cp","max":40000}
            ]}}
            """.trimIndent() to
                setOf("armor:breastplate", "armor:chain-shirt"),
            """
            {"filter":{"all":[
                {"field":"weapon_property","code":"light"},
                {"field":"weapon_property","code":"finesse"}
            ]},"locale":"EN"}
            """.trimIndent() to
                setOf("weapon:dagger", "weapon:scimitar", "weapon:shortsword"),
            """{"filter":{"field":"material","code":"mat:metal"}}""" to
                setOf("gear:hunting-trap", "gear:tinderbox"),
        )
        for ((arguments, expected) in queries) {
            val result = client.lookup("catalog_search", trialJson.readTree(arguments))
            assertEquals(expected.size, result.path("total").intValue())
            assertEquals(expected, result.path("matches").map { it.path("id").asText() }.toSet())
            assertTrue(result.path("matches").all { it.path("name").asText().isNotBlank() })
        }
    }

    @Test
    fun rulesAreAdvisoryAndRepeatedLookupsHaveIndependentHandshakes() {
        repeat(2) {
            val result = client.lookup("rules_lookup", trialJson.readTree("""{"topics":["EXHAUSTION","OPPORTUNITY"]}"""))
            assertEquals("ADVISORY", result.path("usage").asText())
            assertEquals(listOf("EXHAUSTION", "OPPORTUNITY"), result.path("cards").map { it.path("id").asText() })
        }
    }

    @Test
    fun unknownToolsRawSqlPathsNetworkAndOverbroadArgumentsFailClosed() {
        for (tool in listOf("catalog_dictionary", "campaign_read", "sql", "https://example.invalid/tool")) {
            assertThrows(IllegalArgumentException::class.java) { client.lookup(tool, trialJson.createObjectNode()) }
        }
        val invalid = listOf(
            "[]", "{}", """{"sql":"select * from catalog"}""", """{"path":"/private/catalog"}""",
            """{"url":"https://example.invalid"}""", """{"query":"all weapons"}""",
            """{"filter":{"field":"domain","code":"domain:weapon"},"limit":9}""",
            """{"filter":{"field":"domain","code":"domain:weapon"},"includeReferences":true}""",
            """{"filter":{"field":"unknown","code":"unknown"}}""",
        )
        for (arguments in invalid) {
            assertThrows(IllegalArgumentException::class.java) { client.lookup("catalog_search", trialJson.readTree(arguments)) }
        }
        for (arguments in listOf("""{"topics":[]}""", """{"topics":["UNKNOWN"]}""", """{"topics":["D20","D20"]}""")) {
            assertThrows(IllegalArgumentException::class.java) { client.lookup("rules_lookup", trialJson.readTree(arguments)) }
        }
    }
}
