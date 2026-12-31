package ai.aetherion.server

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

/** Direct guard boundaries complement the real dispatcher and captured HTTP request regressions. */
internal class CampaignResumeAnswerProjectionTest : CampaignPartyFixture() {
    @Test
    fun `quote projection requires exact boundary active seat PLAY QUESTION and displayed ANSWER`() {
        assemble(2)
        send(CampaignVerb.CONTINUE)
        val state = saved()
        val resumed = state.copy(base = state.base.copy(answer = Narration(NarrationKind.ANSWER, "Прежний ответ.", "")))
        val current = HeroLine(who, MoveKind.QUESTION, null, "Что было сказано?")
        val bounded = resumed.copy(base = resumed.base.copy(answer = Narration(NarrationKind.ANSWER, "К".repeat(PUBLIC_LINE_LIMIT), "")))
        val allowed = trialJson.createObjectNode()
        bounded.includeSessionContext(allowed, current)
        assertEquals(PUBLIC_LINE_LIMIT, allowed.at("/priorAnswerBeforeBreak/reply").textValue().length)
        val cases = listOf(
            resumed to current.copy(seat = "p2"),
            resumed to current.copy(kind = MoveKind.FREE),
            resumed.copy(base = resumed.base.copy(phase = CampaignPhase.HANDOFF)) to current,
            resumed.copy(base = resumed.base.copy(answer = null)) to current,
            resumed.copy(base = resumed.base.copy(answer = Narration(NarrationKind.ASK, "Уточните?", ""))) to current,
            resumed.copy(sessionContext = SessionContext(resumed.base.revision - 1, resumed.minute)) to current,
            resumed.copy(sessionContext = null) to current,
        )
        for ((state, line) in cases) {
            val context = trialJson.createObjectNode()
            state.includeSessionContext(context, line)
            assertFalse(context.has("priorAnswerBeforeBreak"))
            assertFalse(context.has("answeredBeforeBreak"))
        }
    }
}
