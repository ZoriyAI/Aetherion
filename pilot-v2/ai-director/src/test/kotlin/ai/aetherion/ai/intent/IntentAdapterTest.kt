package ai.aetherion.ai

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.TurnId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Test

internal class IntentAdapterTest {
    private val adapter = NetworkntIntentAdapter()
    private val source = SpeechSource(CampaignId("table"), ActorId("p1"), TurnId("say"), 4, "Иду")
    private val move = ""","intent":{"type":"MOVE","direction":"влево"}"""

    private fun sample(kind: String, suffix: String = "") = """{"actor":"p1","raw":"Иду","kind":"$kind"$suffix}"""

    private fun refused(json: String) = assertInstanceOf(IntentResult.Rejected::class.java, adapter.decode(json, source))

    @Test
    fun aProposalCanOnlyAwaitReviewEvenAtMaximumConfidence() {
        val action = Proposal.AwaitConfirmation(IntentVerb.MOVE, "влево", null, null)
        val input = sample("INTENT", move + ""","confidence":1""")
        assertEquals(IntentResult.Review(source, action, 1.0), adapter.decode(input, source))
        assertEquals(Refusal.SOURCE, refused(input.replace("p1", "p2")).reason)
        assertEquals(Refusal.SOURCE, refused(input.replace("Иду", "иду")).reason)
    }

    @Test
    fun nonActionsAreValidAloneAndCannotCarryACommand() {
        val types = mapOf("CANCEL" to Proposal.CancelRequest, "DISCUSSION" to Proposal.Discussion, "QUESTION" to Proposal.Question)
        for ((kind, result) in types) {
            assertEquals(IntentResult.Review(source, result, null), adapter.decode(sample(kind), source))
            refused(sample(kind, move))
            refused(sample(kind, ""","intent":{"type":"ATTACK"}"""))
            refused(sample(kind, ""","needs_clarification":true"""))
        }
        val question = ""","clarification_question":"Куда?""""
        assertEquals(IntentResult.Review(source, Proposal.Clarify("Куда?"), null), adapter.decode(sample("CLARIFY", question), source))
        refused(sample("CLARIFY"))
        refused(sample("CLARIFY", question + move))
        refused(sample("CLARIFY", question + ""","needs_clarification":false"""))
        refused(sample("INTENT", move + question))
    }

    @Test
    fun closedNestedObjectsAndStrictParserRejectAuthorityOrMalformedInput() {
        val valid = sample("INTENT", move)
        listOf(
            sample("INTENT"),
            sample("INTENT", move + ""","outcome":true"""),
            sample("INTENT", move + ""","confidence":1.1"""),
            sample("INTENT", move + ""","actor":"p1""""),
            sample("INTENT", ""","intent":{"type":"MOVE","cost":0}"""),
            sample("INTENT", ""","intent":{"type":"MOVE","method":"  "}"""),
            valid.replace("Иду", "   "),
            valid + "{}",
            "[]",
            "{",
            "[".repeat(30) + "]".repeat(30),
        ).forEach { refused(it) }
        assertEquals(Refusal.SIZE, refused("Я".repeat(34000)).reason)
    }
}
