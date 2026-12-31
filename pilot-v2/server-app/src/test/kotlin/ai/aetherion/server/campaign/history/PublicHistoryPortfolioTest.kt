package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test

/** Shared retained public chronology for selection and production-projection checks. */
internal abstract class PublicHistoryPortfolioFixture : CampaignRuntimeFixture() {
    protected val query = "Bronze compass palace terrace violet lantern silver beacon"
    protected val question = HeroLine("p4", MoveKind.QUESTION, null, query)
    protected val quiet = exchange("p4", "Grey roof", "Quiet.")
    protected val older = listOf(
        exchange("p2", "Violet lantern beacon"),
        exchange("p1", "Violet lantern silver"),
        exchange("p1", "Bronze compass palace terrace"),
    ) + List(12) { quiet }
    protected val off = PortfolioPlanner(null)

    protected fun exchange(seat: String, words: String, reply: String = words) =
        Exchange(HeroLine(seat, MoveKind.FREE, null, words), Narration(NarrationKind.SCENE, reply, "No change."))

    protected fun selection(
        planner: PortfolioPlanner,
        records: List<Exchange> = older,
        fixed: List<IndexedValue<Exchange>> = emptyList(),
        line: HeroLine = question,
    ) = PublicHistoryLookup.select(line, records.withIndex().toList(), fixed, emptyList(), planner)

    protected fun positions(selection: HistorySelection) = selection.excerpts.map { it.index }

    protected fun game(records: List<Exchange> = older + List(6) { quiet }): CampaignSessionV2 {
        val initial = campaignDraft(group.copy(heroes = draft(4).heroes), gm)
        return initial.copy(base = initial.base.copy(phase = CampaignPhase.PLAY, story = initial.base.story.copy(history = records)))
    }
}

/** Exercises the caller's anchor policy and shared planner validation without projecting a campaign. */
internal class PublicHistoryPortfolioTest : PublicHistoryPortfolioFixture() {
    @Test
    fun onlyASecondPlaceRelevanceTieCanImprovePublicSeatCoverageAndAdviceRunsOnce() {
        var calls = 0
        val planner = PortfolioPlanner(
            PortfolioSolver { problem ->
                calls++
                assertEquals(2, problem.limit)
                assertEquals(2, problem.familyLimit)
                assertEquals(listOf(0, 0, 1), problem.rows.map { it.family })
                assertEquals(listOf(0, 0, 1), problem.rows.map { it.topic })
                assertEquals(listOf(0, 1, 2), problem.rows.map { it.identity })
                listOf(0, 2)
            },
        )
        val chosen = selection(planner)
        assertEquals(0, calls)
        assertEquals(listOf(2, 0), positions(chosen))
        assertSame(chosen.excerpts, chosen.excerpts)
        assertEquals(1, calls)
        assertEquals(selection(off).chain, chosen.chain)
        assertEquals(listOf(2, 1), positions(selection(off)))
        assertEquals(listOf(2, 0), positions(selection(planner)))
        assertEquals(2, calls)
    }

    @Test
    fun disabledOfflineFailedAndMalformedAdviceKeepTheExactOriginalSelection() {
        val offline = configuredSolver { if (it == "AETHERION_ORTOOLS_PYTHON") "/aetherion-test-missing-python" else null }
        assertEquals(null, offline)
        val planners = listOf(
            off,
            PortfolioPlanner(offline),
            PortfolioPlanner(PortfolioSolver { error("isolated solver failure") }),
            PortfolioPlanner(PortfolioSolver { null }),
            PortfolioPlanner(PortfolioSolver { listOf(0, 0) }),
            PortfolioPlanner(PortfolioSolver { listOf(2, 0) }),
            PortfolioPlanner(PortfolioSolver { listOf(0, 3) }),
            PortfolioPlanner(PortfolioSolver { listOf(0) }),
            PortfolioPlanner(PortfolioSolver { listOf(0, 1) }),
        )
        planners.forEach { planner ->
            repeat(2) { assertEquals(listOf(2, 1), positions(selection(planner))) }
        }
    }

    @Test
    fun anOtherwiseValidCoverageImprovementCannotDropThePinnedBestExcerpt() {
        var calls = 0
        val planner = PortfolioPlanner(
            PortfolioSolver {
                calls++
                listOf(1, 2)
            },
        )
        assertEquals(listOf(2, 1), positions(selection(planner)))
        assertEquals(1, calls)
    }

    @Test
    fun anyMatchingLaterCorrectionOutranksDiversificationWithoutCallingTheSolver() {
        var calls = 0
        val planner = PortfolioPlanner(
            PortfolioSolver {
                calls++
                error("correction is mandatory")
            },
        )
        val records = older.toMutableList().also { it[3] = exchange("p1", "Bronze compass moved") }
        assertEquals(listOf(2, 3), positions(selection(planner, records)))
        assertEquals(0, calls)
    }

    @Test
    fun easySaturatedWeakAndCapacityLimitedInputsDoNotCallTheSolver() {
        var calls = 0
        val planner = PortfolioPlanner(
            PortfolioSolver {
                calls++
                error("no genuine coverage choice")
            },
        )
        val sameSeat = older.map { it.copy(hero = it.hero.copy(seat = "p1")) }
        val diverse = older.toMutableList().also { it[1] = it[1].copy(hero = it[1].hero.copy(seat = "p2")) }
        val weaker = older.toMutableList().also { it[0] = exchange("p2", "Violet lantern") }
        val capacity = List(15) { IndexedValue(100 + it, quiet) }
        assertEquals(listOf(2, 1), positions(selection(planner, sameSeat)))
        assertEquals(listOf(2, 1), positions(selection(planner, diverse)))
        assertEquals(listOf(2, 1), positions(selection(planner, weaker)))
        assertEquals(listOf(2), positions(selection(planner, fixed = capacity)))
        assertTrue(selection(planner, fixed = capacity + IndexedValue(200, quiet)).excerpts.isEmpty())
        assertTrue(selection(planner, line = question.copy(kind = MoveKind.FOLLOW, thread = ThreadName.CENTRAL)).excerpts.isEmpty())
        assertTrue(selection(planner, line = question.copy(words = "Clouds")).excerpts.isEmpty())
        assertEquals(listOf(0), positions(selection(planner, records = listOf(older[2]) + List(9) { quiet })))
        assertEquals(0, calls)
    }
}

/** Exercises deferred public GM fields through the production continuity projection. */
internal class PublicHistoryPortfolioProjectionTest : PublicHistoryPortfolioFixture() {
    @Test
    fun authoritativeAccountsDoNotMaterializeOptionalGmEvidence() {
        var calls = 0
        val planner = PortfolioPlanner(
            PortfolioSolver {
                calls++
                listOf(0, 2)
            },
        )
        val state = game()
        val projected = CampaignContinuity.project(state, question, planner)
        val baseline = CampaignContinuity.project(state, question, off)
        assertFalse(projected.accounts.isEmpty())
        assertEquals(baseline.chain, projected.chain)
        assertEquals(baseline.accounts, projected.accounts)
        assertEquals(0, calls)
        assertSame(projected.fields, projected.fields)
        assertEquals(1, calls)
        assertEquals(baseline.chain, projected.chain)
    }

    @Test
    fun realProjectionKeepsPrivateRecentFixedAndRelatedScopesWhileOnlyTiedEvidenceChanges() {
        var calls = 0
        val planner = PortfolioPlanner(
            PortfolioSolver { problem ->
                calls++
                assertEquals(3, problem.rows.size)
                listOf(0, 2)
            },
        )
        val records = (older + List(6) { quiet }).toMutableList().also {
            it[5] = exchange("p3", "$query PRIVATE_CANARY")
            it[6] = exchange("p3", "$query STATEMENT_CANARY")
            it[20] = exchange("p3", "$query RECENT_CANARY")
        }
        val state = game(records).copy(
            journey = CampaignJourney(deeds = listOf(DirectAid("private", 1L, 5, FIRST_PLACE, ResidentKey.OPENING))),
            remarks = listOf(PublicRemark(6, 0)),
        )
        val before = trialJson.writeValueAsString(state)
        val baseline = CampaignContinuity.context(state, question, off)
        val fields = CampaignContinuity.context(state, question, planner)
        assertEquals(baseline - "evidence", fields - "evidence")
        val evidence = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(fields["evidence"])
        assertEquals(listOf(1, 3, 4, 15), evidence.map { it["position"].intValue() })
        assertEquals(listOf("p2", "p1", "p4", "p4"), evidence.map { it["intention"]["seat"].textValue() })
        assertFalse("PRIVATE_CANARY" in trialJson.writeValueAsString(fields))
        assertFalse("STATEMENT_CANARY" in evidence.toString() || "RECENT_CANARY" in evidence.toString())
        assertEquals(before, trialJson.writeValueAsString(state))
        assertEquals(1, calls)
    }

    @Test
    fun aForeignCampaignHasNoPreviousCandidatesOrEvidenceEvenWithTheSamePlannerAndQuestion() {
        var calls = 0
        val planner = PortfolioPlanner(
            PortfolioSolver {
                calls++
                listOf(0, 2)
            },
        )
        CampaignContinuity.context(game(), question, planner)
        val foreign = CampaignContinuity.context(game(List(21) { quiet }), question, planner)
        assertEquals(CampaignContinuity.context(game(List(21) { quiet }), question, off), foreign)
        assertFalse("compass" in trialJson.writeValueAsString(foreign))
        assertEquals(1, calls)
    }

    @Test
    fun realInstalledOptimizerCanDiversifyTheProductionPublicProjection() {
        val python = System.getenv("AETHERION_TEST_ORTOOLS_PYTHON")
        assumeTrue(!python.isNullOrBlank(), "Optional operator-supplied isolated OR-Tools environment")
        val planner = PortfolioPlanner(OrToolsProcess(requireNotNull(python)))
        val first = CampaignContinuity.context(game(), question, planner)
        val evidence = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(first["evidence"])
        assertEquals(listOf(1, 3, 4, 15), evidence.map { it["position"].intValue() })
        assertEquals(first, CampaignContinuity.context(game(), question, planner))
    }
}
