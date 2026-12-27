package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignResidentAgencyGuardTest : CampaignRuntimeFixture() {
    private var first = "Дина"
    private var second = "Лев"
    private var third = "Мира"
    private var proposal = "DUEL_OPENING"
    private var available = emptyList<String>()

    override val gm = StoryPort { role, context ->
        val json = trialJson.readTree(context)
        when (role) {
            StoryRole.ARCHITECT -> {
                val world = trialJson.readTree(super.gm.propose(role, context)) as ObjectNode
                world.put("person", first)
                    .put("secondPerson", second).put("secondNeed", "Вернуть часы")
                    .put("thirdPerson", third).put("thirdNeed", "Найти переводчика").toString()
            }
            StoryRole.ACTIVITY -> {
                available = json.required("activities").map { it.textValue() }
                trialJson.writeValueAsString(ActivityOffer(proposal, ""))
            }
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun nfdAndCollapsedWhitespaceDuplicateResidentNamesAreRejected() {
        first = "Ёлка"
        second = "Е\u0308лка"
        assertThrows(StorageFailure.Unavailable::class.java) { send(CampaignVerb.CREATE, group) }
        first = "Дина М"
        second = "Дина   М"
        assertThrows(StorageFailure.Unavailable::class.java) { send(CampaignVerb.CREATE, group) }
    }

    @Test
    fun negatedResidentNameDoesNotLockDuelOntoExcludedPerson() {
        launch()
        proposal = "DUEL_OPENING"
        val clarified = say("Я не хочу драться с Дина, вызываю Льва")
        assertTrue("DUEL_SECOND" in available)
        assertTrue("DUEL_OPENING" !in available)
        assertEquals("ASK", trialJson.valueToTree<ObjectNode>(clarified).required("answer").required("kind").asText())
        assertEquals(null, clarified["activity"])
        assertEquals(null, clarified["battle"])
    }

    @Test
    fun nfdInputMatchesNfcResidentNameAndPreventsWrongDuelTarget() {
        second = "Ёлка"
        launch()
        proposal = "DUEL_OPENING"
        val clarified = say("Начинаю поединок. Мой противник — Е\u0308лка!")
        assertEquals(listOf("SHORT", "HIRE_SECOND", "LONG", "AID_SECOND", "DUEL_SECOND"), available)
        assertEquals("ASK", trialJson.valueToTree<ObjectNode>(clarified).required("answer").required("kind").asText())
        assertEquals(null, clarified["activity"])
    }

    @Test
    fun unboundNegationsDoNotLetTheModelInventAnOpponent() {
        launch()
        proposal = "DUEL_THIRD"
        for (line in listOf("Не трогай Дина", "Не хочу драться с Диной", "Не буду бить Миру", "Don’t fight anyone")) {
            val answer = say(line)
            assertEquals("ASK", trialJson.valueToTree<ObjectNode>(answer).required("answer").required("kind").asText())
            assertEquals(null, answer["activity"])
        }
    }

    @Test
    fun explicitAlternativeCanStillBeProposedWithoutStartingCombat() {
        launch()
        proposal = "DUEL_THIRD"
        val answer = say("Не Дина, а Мира")
        assertEquals(listOf("SHORT", "HIRE_CLARIFY", "LONG", "AID_THIRD", "DUEL_THIRD"), available)
        assertEquals("Мира", (answer["activity"] as Map<*, *>)["person"])
        assertEquals(null, answer["battle"])
    }
}
