package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ServiceIntentTest : CampaignPartyFixture() {
    private var assessment = """{"worker":"SELF"}"""
    private val checks = mutableListOf<String>()
    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("HIRE_CLARIFY", ""))
            StoryRole.SERVICE_INTENT -> {
                checks.add(context)
                assessment
            }
            StoryRole.GM -> trialJson.writeValueAsString(Narration(NarrationKind.SCENE, "Он согласен.", "Дверь мастерской открыта."))
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun sharedVoluntaryWorkGoesBackToTheSceneAndTheQuestionCannotSpendOrHire() {
        assemble(1)
        val words = "Предлагаю вместе открыть мастерскую для тех, кто остался без крова."
        val first = say(words)
        assertEquals(NarrationKind.SCENE, (first["answer"] as Narration).kind)
        assertEquals(listOf(trialJson.writeValueAsString(mapOf("current" to words))), checks)
        val earlier = saved()
        assessment = """{"worker":"OTHER"}"""
        val ask = say("Найдите перевозчика за плату.")
        assertTrue((ask["answer"] as Narration).reply.contains("исполнителе"))
        assertEquals(earlier.actors, saved().actors)
        assertEquals(earlier.growth, saved().growth)
        assertNull(saved().services)
        assertNull(ask["activity"])
    }

    @Test
    fun malformedAdviceLeavesTheOriginalRequestUncommitted() {
        assemble(1)
        val original = saved()
        for (invalid in listOf("{}", """{"worker":"OTHER","cost":10}""", """{"worker":"UNKNOWN"}""")) {
            assessment = invalid
            assertThrows(StorageFailure.Unavailable::class.java) { say("Я помогу сама.") }
            assertEquals(original, saved())
        }
        assessment = """{"worker":"NEITHER"}"""
        assertEquals(NarrationKind.SCENE, (say("Я отказываюсь от найма.")["answer"] as Narration).kind)
    }
}
