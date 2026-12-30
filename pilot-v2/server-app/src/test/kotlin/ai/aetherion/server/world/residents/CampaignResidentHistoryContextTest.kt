package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignResidentHistoryContextTest : CampaignRuntimeFixture() {
    private val contexts = mutableListOf<JsonNode>()
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.GM) {
            contexts.add(trialJson.readTree(context))
            trialJson.writeValueAsString(Narration(NarrationKind.SCENE, "Дина слушает.", "Разговор продолжается."))
        } else {
            super.gm.propose(role, context)
        }
    }

    @Test
    fun `a reopened encounter contributes public outcome participants and old actor cause without health details`() {
        launch()
        reply = "DUEL"
        say("Вызываю Дину на поединок.")
        faces.addAll(listOf(20, 1))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        action = "TRUCE"
        send(CampaignVerb.NPC_STEP)
        reply = "SCENE"
        repeat(8) { say("Смотрю на погоду $it") }
        val context = contexts.last()
        val continuity = context["continuity"]
        val resident = continuity["residentEncounters"].single()
        assertEquals("resident:opening", resident["resident"].textValue())
        assertEquals("TRUCE", resident["lastEncounter"].textValue())
        assertEquals(listOf("p1"), resident["participants"].map { it.textValue() })
        assertEquals("Вызываю Дину на поединок.", continuity["evidence"].first()["intention"]["words"].textValue())
        assertEquals(1, continuity["evidence"].first()["position"].intValue())
        assertFalse(resident.has("health") || resident.has("hp") || resident.has("maxHp"))
        assertFalse(context.has("battle") || context.has("actors"))
        assertTrue(context["duelClosed"].booleanValue())
        assertTrue(faces.isEmpty())
    }
}
