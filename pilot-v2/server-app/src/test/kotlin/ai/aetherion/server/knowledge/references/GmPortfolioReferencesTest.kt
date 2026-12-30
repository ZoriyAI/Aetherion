package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogDomain
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test

/** Only explicitly named own cards compete; names, private state and explanation never enter the solver. */
internal class GmPortfolioReferencesTest : CombatFixture() {
    private val view = mapOf(
        "phase" to CampaignPhase.PLAY,
        "seat" to "p1",
        "sheet" to emptyMap<String, String>(),
        "equippedWeapon" to mapOf("id" to "weapon:dagger", "instanceId" to "PRIVATE_INSTANCE"),
        "selectedSpells" to listOf("spell:healing-word"),
        "preparedCureWounds" to true,
        "spellOptions" to listOf("spell:fire-bolt"),
        "runtime" to "PRIVATE_RUNTIME",
    )

    @Test
    fun firstExplicitSpellAndWeaponRemainUnderCompetingOwnCardBudgetInBothLanguages() {
        val ids = listOf(
            "spell:cure-wounds" to CatalogDomain.SPELL,
            "spell:healing-word" to CatalogDomain.SPELL,
            "weapon:dagger" to CatalogDomain.WEAPON,
        )
        val provider = LocalSqliteReferenceProvider(catalog)
        val named = ids.map { (id, domain) -> requireNotNull(provider.card(BlueprintId(id), domain)) }
        for (words in listOf(named.joinToString(", ") { it.en.name }, named.joinToString(", ") { it.ru.name })) {
            var calls = 0
            val planner = PortfolioPlanner(
                PortfolioSolver { problem ->
                    calls++
                    assertEquals(2, problem.limit)
                    assertEquals(3, problem.rows.size)
                    assertEquals(listOf(0, 0, 1), problem.rows.map { it.family })
                    listOf(0, 2)
                },
            )
            val context = trialJson.createObjectNode().put("continuity", "unchanged")
            GmReferences(catalog, { true }, planner).attach(context, view, HeroLine("p1", MoveKind.QUESTION, null, words))
            assertEquals(1, calls, words)
            assertEquals(listOf("spell:cure-wounds", "weapon:dagger"), cards(context))
            assertEquals("unchanged", context.required("continuity").asText())
            assertFalse("PRIVATE_" in context.toString())
            assertFalse(context.required("gmReferences").has("reason"))
        }
    }

    @Test
    fun disabledOrFailedPlannerKeepsOriginalSheetOrderDespiteReversedMentionOrder() {
        val line = HeroLine("p1", MoveKind.QUESTION, null, "Cure Wounds, Healing Word, dagger")
        for (planner in listOf(PortfolioPlanner(null), PortfolioPlanner(PortfolioSolver { error("isolated solver failure") }))) {
            val context = trialJson.createObjectNode()
            GmReferences(catalog, { true }, planner).attach(context, view, line)
            assertEquals(listOf("weapon:dagger", "spell:healing-word"), cards(context))
        }
    }

    @Test
    fun wrongSeatMissingSheetOptionsUnknownCardsAndActionsCannotReachSelection() {
        var calls = 0
        val planner = PortfolioPlanner(
            PortfolioSolver {
                calls++
                error("must not receive inaccessible candidates")
            },
        )
        val references = GmReferences(catalog, { true }, planner)
        val line = HeroLine("p1", MoveKind.QUESTION, null, "Cure Wounds, Healing Word, dagger")
        for (projected in listOf(view - "sheet", view + ("seat" to "p2"), view + ("phase" to CampaignPhase.HANDOFF))) {
            val context = trialJson.createObjectNode()
            references.attach(context, projected, line)
            assertFalse(context.has("gmReferences"))
        }
        for (request in listOf(line.copy(kind = MoveKind.FREE), line.copy(words = "Fire Bolt and weapon:missing"))) {
            val context = trialJson.createObjectNode()
            references.attach(context, view, request)
            assertFalse(context.has("gmReferences"))
        }
        assertEquals(0, calls)
    }

    @Test
    fun configuredRealSolverKeepsFirstMentionAndOwnDomainDiversity() {
        val solver = configuredSolver { key ->
            if (key == "AETHERION_ORTOOLS_PYTHON") System.getenv("AETHERION_TEST_ORTOOLS_PYTHON") else null
        }
        assumeTrue(solver != null, "Requires the isolated OR-Tools interpreter")
        val context = trialJson.createObjectNode()
        val line = HeroLine("p1", MoveKind.QUESTION, null, "Cure Wounds, Healing Word, dagger")
        GmReferences(catalog, { true }, PortfolioPlanner(requireNotNull(solver))).attach(context, view, line)
        assertEquals(listOf("spell:cure-wounds", "weapon:dagger"), cards(context))
        assertFalse("PRIVATE_" in context.toString())
    }

    @Test
    fun everyExplicitThirdTopicHasItsCompleteSourceInTheQuestionLanguage() {
        for (intro in listOf("Как работают", "How do")) {
            val words = "$intro Cure Wounds, Healing Word, dagger?"
            val context = trialJson.createObjectNode()
            GmReferences(catalog, { true }, PortfolioPlanner { listOf(0, 2) })
                .attach(context, view, HeroLine("p1", MoveKind.QUESTION, null, words))
            val references = context.required("gmReferences")
            val extra = references.required("otherNamed").single()
            assertEquals("spell:healing-word", extra.required("id").asText())
            val provider = LocalSqliteReferenceProvider(catalog)
            val source = requireNotNull(provider.card(BlueprintId("spell:healing-word"), CatalogDomain.SPELL))
            val localized = if (intro == "How do") source.en else source.ru
            assertEquals(localized.description, extra.required("description").asText())
            assertFalse(references.required("additionalTopicsPending").asBoolean())
            assertFalse(references.toString().contains("PRIVATE_"))
        }
    }

    private fun cards(context: ObjectNode) = context.required("gmReferences").required("cards").map { it.required("id").asText() }
}
