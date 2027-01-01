package ai.aetherion.server

import ai.aetherion.catalog.CatalogText
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.util.logging.Handler
import java.util.logging.LogRecord
import java.util.logging.Logger

/** Exercises the production configuration boundary, rather than only an injected unavailable solver. */
internal class ConfiguredPortfolioPlannerTest : ArchitectVocabularyFixture() {
    @Test
    fun offAndUnknownSwitchNeverReadPathsOrEvaluateCandidates() {
        for (switch in listOf("0", "unknown")) {
            val planner = configuredPortfolioPlanner { key ->
                if (key == "AETHERION_OPTIMIZER") switch else error("must not read interpreter")
            }
            assertFalse(planner.enabled)
            assertEquals(
                listOf("ordinary"),
                planner.select(
                    PlanningScope.GM,
                    listOf("candidate"),
                    1,
                    1,
                    { error("family") },
                    { error("topic") },
                    { error("identity") },
                    listOf("ordinary"),
                ),
            )
        }
    }

    @Test
    fun configuredUnavailableRetainsEnabledApplicableArchitectBaselineAndOfflineStatus() {
        val original = withTerms(group, spells.keys + skills)
        val expected = setOf("classWIZARD") +
            spells.values.filter { ClassBasis.WIZARD.spellList in it.classes }.take(4).map { it.id } +
            Skill.entries.filter { it in CharacterSheetClassRules.forClass(ClassBasis.WIZARD).skills }.take(4).map { it.name }
        val legacy = original.architectGroup(PortfolioPlanner(null))
        assertFalse(legacy.worldTerms?.names?.keys == expected)
        val paths = listOf(null, "", "relative", "invalid\u0000path", "/aetherion-test-missing-python")
        val cases = listOf(null, "1").flatMap { mode -> paths.map { path -> mode to path } }
        for ((switch, python) in cases) {
            val messages = mutableListOf<String>()
            val handler = diagnosticHandler(messages)
            val logger = Logger.getLogger(PortfolioPlanner::class.java.name)
            logger.addHandler(handler)
            try {
                val planner = configuredPortfolioPlanner { key ->
                    if (key == "AETHERION_OPTIMIZER") switch else python
                }
                assertTrue(planner.enabled)
                repeat(2) { assertEquals(expected, original.architectGroup(planner).worldTerms?.names?.keys) }
                assertEquals(spells.size + skills.size + 1, original.worldTerms?.names?.size)
                assertTrue(messages.any { "stage=CONFIG reason=INTERPRETER_UNAVAILABLE outcome=OFFLINE" in it })
                assertFalse(messages.any { "path" in it || "aetherion-test" in it || "OPTIMAL" in it })
            } finally {
                logger.removeHandler(handler)
            }
        }
    }

    @Test
    fun unavailableAdapterKeepsNullableProbeAndGmCompleteOrderedBaseline() {
        val read: (String) -> String? = { key -> if (key == "AETHERION_OPTIMIZER") "1" else "relative" }
        assertNull(configuredSolver(read))
        val planner = configuredPortfolioPlanner(read)
        assertTrue(planner.enabled)
        val candidates = listOf(1300, 1200, 400, 400, 400).mapIndexed { index, cost ->
            GmAdditionalReference("reference:$index", CatalogDomain.SPELL, CatalogText("x", "y".repeat(cost - 1)))
        }
        val expected = listOf(0, 2, 3).map(candidates::get)
        repeat(2) {
            assertEquals(expected, GmAdditionalReferences(planner).select(candidates))
            assertEquals(expected, GmAdditionalReferences(PortfolioPlanner(null)).select(candidates))
        }
    }
}

/** Captures only sanitized configuration diagnostics and leaves global logger configuration untouched. */
private fun diagnosticHandler(messages: MutableList<String>): Handler = object : Handler() {
    override fun publish(record: LogRecord) {
        messages += record.message
    }
    override fun flush() = Unit
    override fun close() = Unit
}
