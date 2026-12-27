package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class GrowthKnowledgeTest : CombatFixture() {
    private val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")

    @Test
    fun advancementKeepsOnlySuppliedPublicEvidenceEvenWithAllGmToolsEnabled() {
        val inputs = mutableListOf<Pair<StoryRole, String>>()
        val config = RoleKnowledgeConfig(gm = true, gmTools = true, rulesMcp = true, catalogMcp = true)
        val director = KnowledgeDirector(
            StoryPort { role, body ->
                inputs += role to body
                """{"event":0}"""
            },
            catalog,
            file,
            config,
        )
        val events = """{"events":[{"id":1,"reply":"Увидели щит.","development":"Владелец заговорил об отдыхе."}]}"""
        assertEquals("""{"event":0}""", director.propose(StoryRole.ADVANCEMENT, events))
        assertEquals(listOf(StoryRole.ADVANCEMENT to events), inputs)
    }
}
