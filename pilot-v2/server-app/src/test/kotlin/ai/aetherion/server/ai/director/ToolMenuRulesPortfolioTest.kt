package ai.aetherion.server

import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import java.util.logging.Handler
import java.util.logging.LogRecord
import java.util.logging.Logger

private val config = RoleKnowledgeConfig(rulesMcp = true)
private val reviewed = listOf("TRAVEL", "HIDE", "SLOT", "D20", "INFLUENCE")
private val prefix = reviewed + listOf("FOOD_WATER", "WEATHER", "EXTENDED_TRAVEL", "LIGHT", "PASSIVE")

/** Real menu admission, pinning and displayed coverage remain authoritative over numeric row ownership. */
internal class ToolMenuRulesPortfolioTest {
    @Test
    fun actualDirectorBriefActivatesPlanningWithoutChangingReviewedCardsOrScene() {
        var calls = 0
        val scene = trialJson.createObjectNode()
        scene.set<ObjectNode>(
            "current",
            trialJson.createObjectNode().put("kind", "FREE").put("words", "travel stealth spell PRIVATE_INPUT"),
        )
        scene.set<ObjectNode>("rulesReference", trialJson.valueToTree(DirectorRules.brief(StoryRole.GM, scene)))
        val before = scene.deepCopy()
        assertEquals(reviewed, scene.path("rulesReference").path("cards").map { it.path("id").asText() })
        val menu = ToolMenu(
            scene,
            config,
            StoryRole.GM,
            PortfolioPlanner { problem ->
                calls++
                assertEquals(5, problem.limit)
                assertEquals(5, problem.familyLimit)
                assertEquals(10, problem.rows.size)
                assertEquals(4, problem.rows.map { it.family }.toSet().size)
                optimum(problem)
            },
        )
        assertEquals(1, calls)
        assertEquals(reviewed + listOf("FOOD_WATER", "WEATHER", "LIGHT", "RITUAL", "ATTITUDE"), ids(menu))
        assertEquals(before, scene)
        assertMenu(menu)
        assertFalse(menu.options.values.any { "PRIVATE_INPUT" in it.arguments.toString() })
    }

    @Test
    fun duplicateDirectCardsAndLinksNeverUseAnotherDisplaySlot() {
        val pinned = listOf("TRAVEL", "FOOD_WATER", "HIDE", "SLOT", "CRAFT")
        val menu = menu(listOf("TRAVEL", "TRAVEL") + pinned.drop(1), PortfolioPlanner(::optimum))
        assertEquals(pinned, ids(menu).take(pinned.size))
        assertMenu(menu)
        assertEquals(1, ids(menu).count { it == "FOOD_WATER" })
        assertTrue("TOOLS" in ids(menu))
        assertTrue("RITUAL" in ids(menu))
    }

    @Test
    fun sharedRelatedIdentitiesRetainEveryLegitimateSourceFamily() {
        var calls = 0
        val pinned = listOf("HIDE", "SEARCH", "TRAVEL", "SLOT", "ATTACK")
        val result = menu(
            pinned,
            PortfolioPlanner { problem ->
                calls++
                assertEquals(13, problem.rows.size)
                assertEquals(11, problem.rows.map { it.identity }.toSet().size)
                assertEquals(5, problem.rows.map { it.family }.toSet().size)
                optimum(problem)
            },
        )
        assertEquals(1, calls)
        assertEquals(pinned + listOf("LIGHT", "PASSIVE", "FOOD_WATER", "RITUAL", "COVER"), ids(result))
        assertMenu(result)
    }
}

/** Failure and saturation cases verify exact fallback without assigning a rule outcome. */
internal class ToolMenuRulesFallbackPortfolioTest {
    @Test
    fun aliasOwnershipImprovementCannotReplaceTheExactVisiblePrefix() {
        val pinned = listOf("HIDE", "SEARCH", "TRAVEL", "SLOT", "ATTACK")
        val expected = ids(menu(pinned, PortfolioPlanner(null)))
        val messages = diagnostics {
            // A SEARCH alias adds a numeric family while these displayed IDs cover the same three sources.
            val result = menu(pinned, PortfolioPlanner { listOf(0, 2, 3, 5, 6) })
            assertEquals(expected, ids(result))
        }
        assertTrue(messages.any { "scope=RULE_LINKS reason=IMPROVED" in it })
        assertTrue(messages.any { "scope=RULE_LINKS reason=DISPLAY_COVERAGE_UNCHANGED" in it })
        assertFalse(messages.any { "HIDE" in it || "SEARCH" in it })
    }

    @Test
    fun noSolverCallWithoutRoomCompetitionOrPossibleCoverageGain() {
        var calls = 0
        val planner = PortfolioPlanner {
            calls++
            error("must not be called")
        }
        val full = DirectorRules.index().take(12)
        assertEquals(full.take(10), ids(menu(full, planner)))
        assertEquals(listOf("TRAVEL", "FOOD_WATER", "WEATHER", "EXTENDED_TRAVEL"), ids(menu(listOf("TRAVEL"), planner)))
        val saturated = listOf("HIDE", "SEARCH", "TRAVEL", "D20", "DC")
        assertEquals(ids(menu(saturated, PortfolioPlanner(null))), ids(menu(saturated, planner)))
        assertTrue(menu(emptyList(), planner).options.isEmpty())
        assertTrue(ToolMenu(scene(reviewed), config.copy(rulesMcp = false), StoryRole.GM, planner).options.isEmpty())
        assertEquals(0, calls)
    }

    @Test
    fun disabledUnavailableMalformedAndShortSolutionsKeepTheExactOldPrefix() {
        val submissions = listOf(null, emptyList(), listOf(0), listOf(0, 0), listOf(100), listOf(1, 0), listOf(0, 1, 2, 3, 4, 5))
        assertEquals(prefix, ids(menu(reviewed, PortfolioPlanner(null))))
        for (submission in submissions) {
            var calls = 0
            assertEquals(
                prefix,
                ids(
                    menu(
                        reviewed,
                        PortfolioPlanner {
                            calls++
                            submission
                        },
                    ),
                ),
            )
            assertEquals(1, calls)
        }
        repeat(2) {
            assertEquals(prefix, ids(menu(reviewed, PortfolioPlanner { error("PRIVATE_FAILURE") })))
        }
    }

    @Test
    fun unavailableDiagnosticsContainOnlyScopeReasonAndNumericCounts() {
        val messages = diagnostics {
            assertEquals(prefix, ids(menu(reviewed, PortfolioPlanner { null })))
        }
        assertTrue(messages.any { it == "component=optimizer scope=RULE_LINKS reason=NO_SOLUTION_AVAILABLE candidates=10 selected=0" })
        assertFalse(messages.any { "TRAVEL" in it || "PRIVATE" in it })
    }

    @Test
    fun configuredRealOrToolsImprovesTheActualMenuAndPreservesPinnedPrefix() {
        val solver = configuredSolver { key ->
            if (key == "AETHERION_ORTOOLS_PYTHON") System.getenv("AETHERION_TEST_ORTOOLS_PYTHON") else null
        }
        assumeTrue(solver != null, "Requires the isolated OR-Tools interpreter")
        for (pinned in listOf(reviewed, listOf("HIDE", "SEARCH", "TRAVEL", "SLOT", "ATTACK"))) {
            val ordinary = ids(menu(pinned, PortfolioPlanner(null)))
            val selected = menu(pinned, PortfolioPlanner(requireNotNull(solver)))
            assertEquals(pinned, ids(selected).take(pinned.size))
            assertTrue(ids(selected).any { it == "RITUAL" || it == "CONCENTRATION" })
            assertFalse(ordinary.any { it == "RITUAL" || it == "CONCENTRATION" })
            assertMenu(selected)
        }
    }
}

private fun menu(topics: List<String>, planner: PortfolioPlanner) = ToolMenu(scene(topics), config, StoryRole.GM, planner)

private fun scene(topics: List<String>): ObjectNode = trialJson.createObjectNode().also { scene ->
    scene.set<ObjectNode>("rulesReference", trialJson.valueToTree(mapOf("cards" to topics.map { mapOf("id" to it) })))
}

private fun ids(menu: ToolMenu) = menu.options.values.map { it.domain }

private fun assertMenu(menu: ToolMenu) {
    assertEquals(10, menu.options.size)
    assertEquals(ids(menu).size, ids(menu).distinct().size)
    menu.options.forEach { (key, choice) ->
        assertEquals("MCP_RULES:${choice.domain}", key)
        assertEquals("MCP_RULES", choice.tool)
        assertEquals(setOf("topics"), choice.arguments.fieldNames().asSequence().toSet())
        assertEquals(listOf(choice.domain), choice.arguments.path("topics").map { it.asText() })
    }
}

/** Small test-only exhaustive oracle exercises the real planner validation rather than choosing domain IDs. */
private fun optimum(problem: PortfolioProblem): List<Int> {
    var best = emptyList<Int>()
    fun visit(next: Int, chosen: List<Int>) {
        if (problem.accepts(chosen) && (best.isEmpty() || problem.score(chosen) > problem.score(best))) best = chosen
        if (chosen.size == problem.limit) return
        for (index in next until problem.rows.size) visit(index + 1, chosen + index)
    }
    visit(0, emptyList())
    return best
}

/** Capture only the two affected diagnostic owners, with handlers always restored even after an assertion. */
private fun diagnostics(run: () -> Unit): List<String> {
    val messages = mutableListOf<String>()
    val handler = object : Handler() {
        override fun publish(record: LogRecord) {
            messages += record.message
        }
        override fun flush() = Unit
        override fun close() = Unit
    }
    val loggers = listOf(PortfolioPlanner::class.java.name, ToolMenu::class.java.name).map(Logger::getLogger)
    loggers.forEach { it.addHandler(handler) }
    try {
        run()
    } finally {
        loggers.forEach { it.removeHandler(handler) }
    }
    return messages
}
