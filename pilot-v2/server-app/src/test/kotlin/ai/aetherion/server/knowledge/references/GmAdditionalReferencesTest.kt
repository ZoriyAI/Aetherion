package ai.aetherion.server

import ai.aetherion.catalog.CatalogText
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import java.util.logging.Handler
import java.util.logging.LogRecord
import java.util.logging.Logger

/** Synthetic texts exercise the actual observer admission and publication; no catalog row is changed. */
internal class GmAdditionalReferencesTest : CombatFixture() {
    @Test
    fun unavailablePackingSkipsAnOversizeRemainderWithoutLosingLaterCompleteMentions() {
        val fixture = AdditionalReferenceFixture()
        val context = fixture.attach(PortfolioPlanner(null))
        assertEquals(fixture.ids.take(2), fixture.pinned(context))
        assertEquals(listOf(2, 4, 5).map(fixture.ids::get), fixture.additional(context))
        assertTrue(context.at("/gmReferences/additionalTopicsPending").asBoolean())
        fixture.assertExact(context)
    }

    @Test
    fun weightedPackingRetainsFourCompleteTopicsInsteadOfThreeWithoutTouchingPinnedEvidence() {
        val fixture = AdditionalReferenceFixture()
        var calls = 0
        val context = fixture.attach(
            PortfolioPlanner { problem ->
                calls++
                assertEquals(5, problem.rows.size)
                assertEquals(2400, problem.budget)
                assertEquals(listOf(1300, 1200, 400, 400, 400), problem.costs)
                listOf(1, 2, 3, 4)
            },
        )
        assertEquals(1, calls)
        assertEquals(fixture.ids.take(2), fixture.pinned(context))
        assertEquals(listOf(3, 4, 5, 6).map(fixture.ids::get), fixture.additional(context))
        assertTrue(context.at("/gmReferences/additionalTopicsPending").asBoolean())
        fixture.assertExact(context)
    }

    @Test
    fun fullyFittingLocalizedEvidenceNeverStartsAnOptimizerAndKeepsEveryCompleteTopic() {
        val fixture = AdditionalReferenceFixture(english = false, compactRussian = true)
        var calls = 0
        val context = fixture.attach(
            PortfolioPlanner {
                calls++
                error("PRIVATE_UNEXPECTED")
            },
        )
        assertEquals(0, calls)
        assertEquals(fixture.ids.drop(2), fixture.additional(context))
        assertFalse(context.at("/gmReferences/additionalTopicsPending").asBoolean())
        fixture.assertExact(context)
    }

    @Test
    fun configuredRealOrToolsPacksFourTopicsUnderTheActualTextBudget() {
        val solver = configuredSolver { key ->
            if (key == "AETHERION_ORTOOLS_PYTHON") System.getenv("AETHERION_TEST_ORTOOLS_PYTHON") else null
        }
        assumeTrue(solver != null, "Requires the isolated OR-Tools interpreter")
        val fixture = AdditionalReferenceFixture()
        val context = fixture.attach(PortfolioPlanner(requireNotNull(solver)))
        assertEquals(listOf(3, 4, 5, 6).map(fixture.ids::get), fixture.additional(context))
        assertEquals(fixture.ids.take(2), fixture.pinned(context))
        fixture.assertExact(context)
    }
}

/** Repeated adapter failures and hostile proposals retain the same complete safe baseline. */
internal class GmAdditionalReferencesFailureTest : CombatFixture() {
    @Test
    fun absentMalformedOverBudgetAndInferiorSuggestionsRetainTheOrderedBaseline() {
        val fixture = AdditionalReferenceFixture()
        val submissions = listOf(null, emptyList(), listOf(0, 1), listOf(0, 0), listOf(4, 3), listOf(99), listOf(1))
        for (submission in submissions) {
            val context = fixture.attach(PortfolioPlanner { submission })
            assertEquals(listOf(2, 4, 5).map(fixture.ids::get), fixture.additional(context))
            fixture.assertExact(context)
        }
        repeat(2) {
            val context = fixture.attach(PortfolioPlanner { error("PRIVATE_ADAPTER_FAILURE") })
            assertEquals(listOf(2, 4, 5).map(fixture.ids::get), fixture.additional(context))
            fixture.assertExact(context)
        }
    }

    @Test
    fun failedPackingDiagnosticsContainOnlyClosedScopeReasonAndCounts() {
        val messages = additionalDiagnostics {
            AdditionalReferenceFixture().attach(PortfolioPlanner { error("PRIVATE_ADAPTER_FAILURE") })
        }
        assertTrue(messages.any { "scope=GM_CONTEXT" in it && "reason=ADAPTER_FAILED" in it })
        assertFalse(messages.any { "PRIVATE_" in it || "spell:" in it || "weapon:" in it || "Named" in it })
    }

    @Test
    fun lookupFailureAndCancellationAreLoggedWithoutPublishingPartialReferencesOrPrivateCause() {
        val fixture = AdditionalReferenceFixture()
        val failures = listOf<Exception>(IllegalStateException("PRIVATE_LOOKUP"), InterruptedException("PRIVATE_CANCEL"))
        for (failure in failures) {
            val messages = additionalDiagnostics {
                try {
                    val context = fixture.attach(PortfolioPlanner(null), ReferenceKnowledgePort { _, _ -> throw failure })
                    assertFalse(context.has("gmReferences"))
                    assertEquals(failure is InterruptedException, Thread.currentThread().isInterrupted)
                } finally {
                    Thread.interrupted()
                }
            }
            assertTrue(messages.any { "component=gmReferences stage=LOOKUP" in it && "outcome=OMITTED" in it })
            assertFalse(messages.any { "PRIVATE_" in it })
        }
    }
}

/** Only real selected-spell identities are admitted; every descriptive sentence is isolated test material. */
private class AdditionalReferenceFixture(private val english: Boolean = true, compactRussian: Boolean = false) {
    val ids = listOf("weapon:dagger") + CampaignSpell.entries.take(6).map { it.id }
    private val costs = listOf(200, 200, 1300, 1200, 400, 400, 400)
    private val cards = ids.mapIndexed { index, id ->
        val name = "Named $index".padEnd(100, 'n')
        val text = CatalogText(name, "x".repeat(costs[index] - name.length))
        val ru = if (compactRussian) CatalogText(name, "я".repeat(100)) else text
        id to ReferenceCard(id, ru, text)
    }.toMap()
    private val view = mapOf(
        "phase" to CampaignPhase.PLAY,
        "seat" to "p1",
        "sheet" to emptyMap<String, String>(),
        "equippedWeapon" to mapOf("id" to ids.first(), "instanceId" to "PRIVATE_INSTANCE"),
        "selectedSpells" to ids.drop(1),
        "spellOptions" to listOf("spell:PRIVATE_OPTION"),
        "runtime" to "PRIVATE_RUNTIME",
    )

    fun attach(
        planner: PortfolioPlanner,
        provider: ReferenceKnowledgePort = ReferenceKnowledgePort { id, _ ->
            cards[id.raw]
        },
    ): ObjectNode {
        val context = trialJson.createObjectNode().put("continuity", "unchanged")
        val intro = if (english) "How do " else "Как работают "
        GmReferences(provider, { true }, planner)
            .attach(context, view, HeroLine("p1", MoveKind.QUESTION, null, intro + ids.joinToString(", ") + "?"))
        return context
    }

    fun pinned(context: ObjectNode) = context.at("/gmReferences/cards").map { it.path("id").asText() }
    fun additional(context: ObjectNode) = context.at("/gmReferences/otherNamed").map { it.path("id").asText() }

    fun assertExact(context: ObjectNode) {
        val extra = context.at("/gmReferences/otherNamed")
        assertTrue(extra.sumOf { it.path("name").asText().length + it.path("description").asText().length } <= 2400)
        extra.forEach { row ->
            val source = cards.getValue(row.path("id").asText())
            val text = if (english) source.en else source.ru
            assertEquals(text.name, row.path("name").asText())
            assertEquals(text.description, row.path("description").asText())
        }
        assertEquals("unchanged", context.path("continuity").asText())
        assertFalse("PRIVATE_" in context.toString())
    }
}

/** Always detach handlers, including assertion failure, without changing global logging configuration. */
private fun additionalDiagnostics(run: () -> Unit): List<String> {
    val messages = mutableListOf<String>()
    val handler = object : Handler() {
        override fun publish(record: LogRecord) {
            messages += record.message
        }
        override fun flush() = Unit
        override fun close() = Unit
    }
    val logs = listOf(PortfolioPlanner::class.java.name, GmReferences::class.java.name).map(Logger::getLogger)
    logs.forEach { it.addHandler(handler) }
    try {
        run()
    } finally {
        logs.forEach { it.removeHandler(handler) }
    }
    return messages
}
