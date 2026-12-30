package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Exercises address clarification through the dispatcher and reopened SQLite, before any GM reply. */
internal class ResidentAddressTest : CampaignRuntimeFixture() {
    private var gmCalls = 0
    private val response = Narration(NarrationKind.SCENE, "В саду слышен шелест листьев.", "У дорожки раскрываются цветы.")

    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ARCHITECT -> {
                val world = trialJson.readTree(super.gm.propose(role, context)) as ObjectNode
                world.put("personRole", "Гончар")
                    .put("secondPerson", "Ива").put("secondNeed", "Починить ограду")
                    .put("secondRole", "Садовница южного сада")
                    .put("thirdPerson", "Мира").put("thirdNeed", "Вернуть книгу")
                    .put("thirdRole", "Садовник восточного сада").toString()
            }
            StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            StoryRole.ACCOUNT_REVIEW -> """{"scope":"PLAY"}"""
            StoryRole.GM -> {
                gmCalls++
                trialJson.writeValueAsString(response)
            }
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun ordinalGardenerAsksForBothCandidatesBeforeAnyResidentSpeaksAndNamedFollowupResumes() {
        launch()
        val before = saved()
        val view = say("Прошу второго садовника рассказать, как здесь учат детей.")
        val answer = view["answer"] as Narration
        assertEquals(NarrationKind.ASK, answer.kind)
        assertTrue("Ива" in answer.reply, answer.reply)
        assertTrue("Мира" in answer.reply, answer.reply)
        assertEquals(0, gmCalls)
        assertNull(view["activity"])
        assertNull(view["battle"])
        assertEquals(before.base.story.history, saved().base.story.history)
        assertEquals(before.actors, saved().actors)
        assertEquals(view, run())

        val clarified = say("Обращаюсь к Мира: расскажи, как здесь учат детей.")
        assertEquals(response, clarified["answer"])
        assertEquals(1, gmCalls)
        assertNull(clarified["pending"])
        assertEquals(response, saved().base.story.history.last().gm)
        assertEquals(clarified, run())
    }

    @Test
    fun secondObjectDoesNotBecomeAnOrdinalResidentAddress() {
        assertOrdinaryResponse("Осматриваю второй горшок у садовой ограды.")
    }

    @Test
    fun secondDayDoesNotBecomeAnOrdinalResidentAddress() {
        assertOrdinaryResponse("Записываю дату: второй день весны, садовники готовят клумбы.")
    }

    @Test
    fun quotedAddressIsReadAsTextRatherThanAnInstructionToChooseASpeaker() {
        assertOrdinaryResponse("Читаю запись в книге: «Прошу второго садовника рассказать, как здесь учат детей».")
    }

    private fun assertOrdinaryResponse(words: String) {
        launch()
        val view = say(words)
        assertEquals(response, view["answer"])
        assertEquals(1, gmCalls)
        assertNull(view["pending"])
        assertEquals(response, saved().base.story.history.last().gm)
    }

    private fun saved(): CampaignSessionV2 {
        var state: CampaignSessionV2? = null
        useStore { state = CampaignDelta.decodeCurrent(requireNotNull(it.load(base)).payload) }
        return requireNotNull(state)
    }
}
