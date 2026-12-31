package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.lang.System.Logger.Level

/** Closed proposal diagnostics preserve the safe fallback and never publish player, model or exception text. */
internal class CampaignCheckDiagnosticTest {
    private val rows = mutableListOf<Pair<Level, String>>()
    private val valid = """{"skill":"PERCEPTION","ability":"WIS","dc":"10","onSuccess":"private success","onFailure":"private failure"}"""
    private val none = """{"skill":"NONE","ability":"","dc":"","onSuccess":"","onFailure":""}"""

    private fun propose(raw: String): CampaignCheck? = CampaignCheck.propose(
        StoryPort { role, context ->
            assertEquals(StoryRole.CHECK, role)
            assertEquals("private player context", context)
            raw
        },
        "private player context",
    ) { level, reason -> rows += level to reason }

    @Test
    fun aValidNoneIsAnOrdinaryUnresolvedDecisionAndAValidPlanStillWorks() {
        assertNull(propose(none))
        assertNotNull(propose(valid))
        assertEquals(
            listOf(Level.INFO to "PROPOSAL_NONE_OUTCOME_UNRESOLVED", Level.INFO to "PROPOSAL_ACCEPTED_OUTCOME_PLANNED"),
            rows,
        )
        assertFalse(rows.toString().contains("private"))
    }

    @Test
    fun invalidProposalsHaveFiniteClosedDiagnosticsAndCanRecoverOnTheNextCall() {
        val invalid = listOf(
            "" to "LENGTH",
            "private".repeat(600) to "LENGTH",
            "{private invalid json" to "JSON",
            "null" to "SHAPE",
            "[]" to "SHAPE",
            "{}" to "SHAPE",
            valid.replace("\"dc\":\"10\"", "\"dc\":10") to "SHAPE",
            valid.replace("\"onFailure\"", "\"private_extra\"") to "SHAPE",
            valid.replace("PERCEPTION", "private_invalid_skill") to "VALUES",
            valid.replace("\"WIS\"", "\"private_invalid_ability\"") to "VALUES",
            valid.replace("\"10\"", "\"010\"") to "VALUES",
            valid.replace("\"10\"", "\"31\"") to "VALUES",
            valid.replace("private failure", "private success") to "VALUES",
            none.replace("\"ability\":\"\"", "\"ability\":\"private_invalid\"") to "VALUES",
        )
        for ((raw, reason) in invalid) {
            repeat(2) { assertNull(propose(raw)) }
            assertEquals(List(2) { Level.WARNING to "PROPOSAL_${reason}_OUTCOME_UNRESOLVED" }, rows.takeLast(2))
        }
        assertNotNull(propose(valid))
        assertEquals(Level.INFO to "PROPOSAL_ACCEPTED_OUTCOME_PLANNED", rows.last())
        assertFalse(rows.toString().contains("private"))
    }

    @Test
    fun aFailedDiagnosticSinkNeverChangesAcceptedOrUnresolvedOutcomes() {
        for (raw in listOf(valid, none, "{private malformed")) {
            val result = CampaignCheck.propose(StoryPort { _, _ -> raw }, "private context") { _, _ ->
                throw IllegalStateException("private sink failure")
            }
            if (raw == valid) assertNotNull(result) else assertNull(result)
        }
    }

    @Test
    fun providerFailuresRemainExplicitAndAreNotReportedAsMalformedProposals() {
        val failure = IllegalStateException("private provider failure")
        assertSame(
            failure,
            assertThrows(IllegalStateException::class.java) {
                CampaignCheck.propose(StoryPort { _, _ -> throw failure }, "private context") { level, reason -> rows += level to reason }
            },
        )
        assertEquals(emptyList<Pair<Level, String>>(), rows)
    }
}
