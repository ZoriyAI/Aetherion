package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class SceneResidentsExclusionGuardTest : CampaignRuntimeFixture() {
    private var candidates = emptyList<String>()

    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ARCHITECT -> {
                val world = trialJson.readTree(super.gm.propose(role, context)) as ObjectNode
                world.put("person", "Паромщик")
                    .put("secondPerson", "Стражник").put("secondNeed", "Охранять пристань")
                    .toString()
            }
            StoryRole.ACTIVITY -> {
                candidates = trialJson.readTree(context).required("activities").map { it.asText() }
                // Deliberately ignore the allowed list to check the server's second validation.
                trialJson.writeValueAsString(ActivityOffer("DUEL_OPENING", ""))
            }
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun protectiveInflectedRussianSpeechRequiresClarificationInsteadOfDuel() {
        launch()
        val clarified = say("Защищаю паромщика от нападения")
        val view = trialJson.valueToTree<ObjectNode>(clarified)
        assertEquals("ASK", view.path("answer").path("kind").asText())
        assertEquals(null, clarified["activity"])
    }

    @Test
    fun englishSpareOrProtectSpeechRequiresClarificationInsteadOfDuel() {
        launch()
        val clarified = say("Spare the ferryman and protect him")
        val view = trialJson.valueToTree<ObjectNode>(clarified)
        assertEquals("ASK", view.path("answer").path("kind").asText())
        assertEquals(null, clarified["activity"])
    }

    @Test
    fun protectedResidentsStayEligibleForPeacefulActivityEvenWhenDuelIsWithheld() {
        launch()
        for (words in listOf("Пощажу паромщика", "Защитить паромщика!", "Protecting the ferryman", "Все, кроме паромщика")) {
            val answer = say(words)
            assertEquals(NarrationKind.ASK, (answer["answer"] as Narration).kind)
            assertEquals(null, answer["battle"])
            assertEquals(null, answer["activity"])
            assertEquals(emptyList<String>(), candidates.filter { it.startsWith("DUEL") })
            assertTrue("AID_OPENING" in candidates)
        }
    }

    @Test
    fun unarmedDuelAndWordsContainingSpareDoNotCountAsProtection() {
        launch()
        val offer = say("Бой без оружия. Fight without weapons in Sparetown.")
        assertEquals(ActivityKind.DUEL, (offer["activity"] as Map<*, *>)["kind"])
        assertEquals(null, offer["battle"])
    }
}
