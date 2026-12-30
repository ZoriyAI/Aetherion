package ai.aetherion.server

import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test

/** Real menu wiring must preserve families after the sixth recognized environment. */
internal class ToolMenuPortfolioTest {
    private val premise = "forest desert mountain swamp arctic coastal underwater cave city workshop illusion"
    private val config = RoleKnowledgeConfig(catalogMcp = true)

    @Test
    fun sixSlotsIncludeGearAndSpellsWhenEnvironmentTopicsCompete() {
        var calls = 0
        val planner = PortfolioPlanner(
            PortfolioSolver { problem ->
                calls++
                assertEquals(6, problem.limit)
                assertEquals(6, problem.familyLimit)
                val byFamily = problem.rows.indices.groupBy { problem.rows[it].family }
                val chosen = byFamily.values.map { it.first() }
                (chosen + problem.rows.indices.filterNot { it in chosen }.take(6 - chosen.size)).sorted()
            },
        )
        val scene = trialJson.createObjectNode().put("premise", premise).put("hidden", "PRIVATE_WORLD")
        val menu = ToolMenu(scene, config, StoryRole.ARCHITECT, planner)
        assertEquals(1, calls)
        assertEquals(6, menu.options.size)
        assertEquals(setOf("MONSTER", "GEAR", "SPELL"), menu.options.values.map { it.domain }.toSet())
        assertTrue("MCP_CATALOG:gear:tool" in menu.options)
        assertTrue("MCP_CATALOG:school:illusion" in menu.options)
        assertFalse(menu.options.values.any { "PRIVATE_WORLD" in it.arguments.toString() })
        menu.options.values.forEach { assertEquals(setOf("filter", "locale", "limit"), it.arguments.fieldNames().asSequence().toSet()) }
    }

    @Test
    fun disabledAndFailedPlannerPreserveExactOldFirstSixKeys() {
        val expected = ArchitectReferenceTopics.select(premise, "").take(6).map { "MCP_CATALOG:" + it.code }
        for (planner in listOf(PortfolioPlanner(null), PortfolioPlanner(PortfolioSolver { error("isolated solver failure") }))) {
            val scene = trialJson.createObjectNode().put("premise", premise)
            assertEquals(expected, ToolMenu(scene, config, StoryRole.GM, planner).options.keys.toList())
        }
    }

    @Test
    fun currentSubjectAndNegationApplyBeforeMenuSelection() {
        var calls = 0
        val planner = PortfolioPlanner(
            PortfolioSolver {
                calls++
                error("no competition")
            },
        )
        val scene = trialJson.createObjectNode().put("premise", premise)
        scene.set<ObjectNode>(
            "current",
            trialJson.createObjectNode().put("words", "Не лес, а пустыня. Без магии. Инструменты."),
        )
        val menu = ToolMenu(scene, config, StoryRole.GM, planner)
        assertEquals(listOf("MCP_CATALOG:env:desert", "MCP_CATALOG:gear:tool"), menu.options.keys.toList())
        assertEquals(0, calls)
        val absent = trialJson.createObjectNode().put("premise", "crystal void")
        assertTrue(ToolMenu(absent, config, StoryRole.ARCHITECT, planner).options.isEmpty())
        assertTrue(ToolMenu(scene, config.copy(catalogMcp = false), StoryRole.GM, planner).options.isEmpty())
        assertEquals(0, calls)
    }

    @Test
    fun configuredRealSolverDoesNotCrowdOutGearOrSpells() {
        val solver = configuredSolver { key ->
            if (key == "AETHERION_ORTOOLS_PYTHON") System.getenv("AETHERION_TEST_ORTOOLS_PYTHON") else null
        }
        assumeTrue(solver != null, "Requires the isolated OR-Tools interpreter")
        val scene = trialJson.createObjectNode().put("premise", premise)
        val menu = ToolMenu(scene, config, StoryRole.ARCHITECT, PortfolioPlanner(requireNotNull(solver)))
        assertEquals(6, menu.options.size)
        assertEquals(setOf("MONSTER", "GEAR", "SPELL"), menu.options.values.map { it.domain }.toSet())
    }
}
