package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class JevAdvisorTest {
    private val scene = """{"influence":{"words":"Починю пристань","need":"Нужно починить пристань"},"hp":6}"""
    private val answer = """{"model":"typesafe/jev-1.16-20261216","answers":{
        "leverage":{"type":"noul","noul":0.87},"contrary":{"type":"noul","noul":0.1},"satisfied":{"type":"noul","noul":0.0}},
        "hp":1000,"command":"HIRE"}"""
    private val gm = StoryPort { _, context -> context }

    @Test
    fun rejectedAndObservedRepliesCannotSpendOrOverwriteAnything() {
        val wrong = listOf(
            answer.replace("leverage", "other"),
            answer.replaceFirst("noul", "choice"),
            answer.replace("0.87", "1.01"),
            answer.replace("1216", "1217"),
            answer + " ".repeat(32768),
        )
        for (reply in wrong) {
            val port = JevAdvisor(gm, JevParley, true) { reply.toByteArray() }
            assertEquals(scene, port.propose(StoryRole.TACTIC, scene))
        }
        val observer = JevAdvisor(gm, JevParley, false) { answer.toByteArray() }
        assertEquals(scene, observer.propose(StoryRole.TACTIC, scene))
    }

    @Test
    fun onlyTypedHintCrossesIntoTheGmAndTheSamePetitionIsNotReassessedOnRepair() {
        var calls = 0
        val port = JevAdvisor(gm, JevParley, true) {
            calls++
            answer.toByteArray()
        }
        assertEquals(scene, port.propose(StoryRole.GM, scene))
        val actual = trialJson.readTree(port.propose(StoryRole.TACTIC, scene))
        assertEquals("REVIEW_NEED", actual.required("parleyAdvice").textValue())
        assertEquals(6, actual.required("hp").intValue())
        assertEquals(3, actual.size())
        assertEquals(scene, port.propose(StoryRole.TACTIC, scene))
        assertEquals(1, calls)
    }

    @Test
    fun unavailableAdvisorDoesNotMaskLocalFailureOrCauseDuplicateNarration() {
        var calls = 0
        val port = JevAdvisor(
            StoryPort { _, _ ->
                calls++
                error("GM")
            },
            JevParley,
            true,
        ) { error("offline") }
        val failure = assertThrows(IllegalStateException::class.java) { port.propose(StoryRole.TACTIC, scene) }
        assertEquals("GM", failure.message)
        assertEquals(1, calls)
    }
}
