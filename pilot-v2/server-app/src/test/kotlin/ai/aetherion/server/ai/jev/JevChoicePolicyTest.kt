package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Both real consumers retain independent interpretation policies while sharing complete Choice admission. */
internal class JevChoicePolicyTest {
    private val world = """{"locale":"EN","concept":"A riverside town","objects":[{"prototype":"focus",
        "meaning":"An arcane focus","options":[{"name":"River Rod","description":"A carved wooden focus"},
        {"name":"Reed Staff","description":"A woven wooden focus"}]}]}""".toByteArray()

    private fun worldReply(confidence: String = "0.8", score: String = "0.8", rest: String = "0.2") =
        """{"model":"typesafe/jev-1.16-20261216","answers":{"object_a":{"type":"choice","choice":"alpha",
            "confidence":$confidence,"probabilities":{"alpha":$score,"beta":$rest,"abstain":0}}}}""".toByteArray()

    private fun residentReply(confidence: String = "0.8", score: String = "0.8", uncertain: String = "0.05"): JsonNode = jevJson.readTree(
        """{"uncertain":{"type":"noul","noul":$uncertain},"focus":{"type":"choice","choice":"wound",
                "confidence":$confidence,"probabilities":{"need":0.2,"objection":0,"talk":0,"wound":$score,"none":0}}}""",
    )

    private fun resident(): JevResidentFocus = requireNotNull(
        JevResidentFocus.from(trialJson.readTree("{}"), trialJson.readTree("""{"person":"Ada","wounded":true}""")),
    )

    @Test
    fun worldRequiresConfidenceWhileResidentOnlyRequiresValidConfidence() {
        assertTrue(jevWorldChoices(world) { worldReply() }.single() != null)
        assertEquals(listOf(null), jevWorldChoices(world) { worldReply(confidence = "0.1") })
        assertEquals(JevSocialSignal.REVIEW_WOUND, resident().signal(residentReply(confidence = "0.1")))
        assertThrows(IllegalArgumentException::class.java) { resident().signal(residentReply(confidence = "1.01")) }
    }

    @Test
    fun exactDecimalThresholdsPreserveSupportAndIndependentUncertaintyBoundaries() {
        val below = "0.799999999999999999999999999999999999"
        assertEquals(listOf(null), jevWorldChoices(world) { worldReply(confidence = below) })
        assertEquals(listOf(null), jevWorldChoices(world) { worldReply(score = below) })
        assertEquals(JevSocialSignal.ABSTAIN, resident().signal(residentReply(score = below)))
        assertEquals(JevSocialSignal.ABSTAIN, resident().signal(residentReply(uncertain = "0.30")))
        assertEquals(
            JevSocialSignal.REVIEW_WOUND,
            resident().signal(residentReply(uncertain = "0.299999999999999999999999999999999999")),
        )
    }

    @Test
    fun malformedChoiceIsRejectedAtCommonEnvelopeAndWorldKeepsItsBaseline() {
        val batch = mapOf(
            "state" to emptyMap<String, Any>(),
            "questions" to mapOf(
                "object_a" to mapOf("type" to "choice", "criteria" to mapOf("alpha" to "A", "beta" to "B", "abstain" to "None")),
            ),
        )
        assertThrows(IllegalArgumentException::class.java) { jevAnswers(batch) { worldReply(rest = "0.3") } }
        repeat(2) { assertEquals(listOf(null), jevWorldChoices(world) { worldReply(rest = "0.3") }) }
        assertTrue(jevWorldChoices(world) { worldReply() }.single() != null)
    }

    @Test
    fun permanentMalformedAdviceCallsGmOncePerCommandWithoutMutatingContext() {
        val original = """{"current":{"kind":"FREE","words":"Ada, what about the wound?"},
            "people":[{"person":"Ada","need":"Get home","wounded":true}]}"""
        var gmCalls = 0
        var providerCalls = 0
        val advisor = JevAdvisor(
            StoryPort { _, context ->
                gmCalls++
                context
            },
            JevSocial,
            true,
        ) {
            providerCalls++
            """{"model":"typesafe/jev-1.16-20261216","answers":$RAW_BAD}""".toByteArray()
        }
        repeat(2) { assertEquals(original, advisor.propose(StoryRole.GM, original)) }
        assertEquals(2, gmCalls)
        assertEquals(1, providerCalls)
    }

    @Test
    fun recoveryDiagnosticUsesOnlyClosedCodesAndCannotLeakProviderExceptionText() {
        val lines = mutableListOf<String>()
        jevAdviceUnavailable(JevAdviceBoundary.WORLD_CHOICE, IllegalArgumentException("secret-provider-payload"), lines::add)
        assertEquals(listOf("JEV_ADVICE stage=WORLD_CHOICE reason=INVALID_RESPONSE attempt=1 outcome=original_context"), lines)
        assertFalse(lines.any { "secret" in it })
        jevAdviceUnavailable(JevAdviceBoundary.SCENARIO, IllegalStateException("private")) { error("broken sink") }
    }

    @Test
    fun interruptionRetainsCancellationAndWorldBaselineWithoutRetry() {
        var calls = 0
        try {
            assertEquals(
                listOf(null),
                jevWorldChoices(world) {
                    calls++
                    throw InterruptedException("private")
                },
            )
            assertTrue(Thread.currentThread().isInterrupted)
            assertEquals(1, calls)
        } finally {
            Thread.interrupted()
        }
    }

    companion object {
        private const val RAW_BAD = """{"uncertain":{"type":"noul","noul":0.05},"focus":{"type":"choice",
            "choice":"wound","confidence":0.9,"probabilities":{"need":0.2,"objection":0,"talk":0,"wound":0.9,"none":0}}}"""
    }
}
