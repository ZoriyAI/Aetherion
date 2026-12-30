package ai.aetherion.server

import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class ArchitectIdeasTest : CombatFixture() {
    private val config = RoleKnowledgeConfig(architect = true, architectTools = true, architectIdeas = true)
    private val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")

    private fun draft() = trialJson.createObjectNode()
        .put("sceneResidents", true)
        .put("premise", "Гавань у леса. Без магии.")
        .put("hidden", "NONPUBLIC")

    @Test
    fun generatorIsOptionalAndExclusiveToTheArchitectDuringDesign() {
        val scene = draft()
        assertEquals(4, ToolMenu(scene, config, StoryRole.ARCHITECT).options.size)
        assertTrue(ToolMenu(scene, config.copy(architectIdeas = false), StoryRole.ARCHITECT).options.isEmpty())
        assertTrue(ToolMenu(scene, config, StoryRole.GM).options.isEmpty())
        assertTrue(ToolMenu(scene.put("placeReturn", true), config, StoryRole.ARCHITECT).options.isEmpty())
        assertTrue(ToolMenu(trialJson.createObjectNode(), config, StoryRole.ARCHITECT).options.isEmpty())
    }

    @Test
    fun sameSettingGivesSameQuestionsAcrossSeatsAndRetriesWithoutHiddenData() {
        val tools = DirectorTools(catalog, file, config) { _, _, _ -> error("network") }
        fun ask(scene: ObjectNode): ObjectNode {
            val before = scene.deepCopy()
            tools.consult(StoryRole.ARCHITECT, scene) { _, query ->
                assertFalse("NONPUBLIC" in query)
                """{"request":"LOCAL_IDEAS:RELATIONS"}"""
            }
            val observation = scene.remove("toolObservation")
            assertEquals(before, scene)
            assertEquals("OK", observation.required("status").asText())
            assertFalse("NONPUBLIC" in observation.toString())
            return observation.required("result") as ObjectNode
        }
        val first = ask(draft())
        assertEquals(first, ask(draft().put("seat", "p2").put("retry", 9)))
        assertEquals("OPTIONAL_QUESTIONS", first.required("kind").asText())
        val paths = first.required("alternatives")
        assertEquals(2, paths.size())
        for (axis in 0..1) {
            assertNotEquals(paths[0][axis], paths[1][axis])
            assertTrue(paths.all { it[axis].asText().endsWith('?') })
        }
    }

    @Test
    fun changingThePublicSettingCanVaryTheQuestionsForEveryFocus() {
        for (focus in ArchitectIdeas.Focus.entries) {
            val variants = listOf("river", "desert", "lake", "snow", "wind", "mine").map { ArchitectIdeas.suggest(focus, it) }
            assertTrue(variants.distinct().size > 1)
            assertTrue(variants.all { it.required("focus").asText() == focus.question })
        }
    }
}
