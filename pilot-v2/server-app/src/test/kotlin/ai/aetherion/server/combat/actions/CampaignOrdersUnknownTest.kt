package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignOrdersUnknownTest : CampaignRuntimeFixture() {
    @Test
    fun unknownHeroTacticReturnsSafeAskWithoutSpendingResources() {
        launch()
        reply = "DUEL"
        say("Начинаем схватку.")
        faces.addAll(listOf(20, 1))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        action = "UNKNOWN"
        val after = say("Хватаю табурет и швыряю через весь зал.")
        val answer = requireNotNull(after["answer"] as? Narration)
        assertEquals(NarrationKind.ASK, answer.kind)
        val battle = requireNotNull(after["battle"] as? Map<*, *>)
        assertFalse(battle["ended"] as Boolean)
        assertEquals("p1", battle["next"])
        val runtime = requireNotNull(after["runtime"] as? Map<*, *>)
        val resources = runtime["resources"] as List<*>
        val actionPool = resources.map { it as Map<*, *> }.single { it["pool"] == "ACTION" }
        assertEquals(1, actionPool["left"])
    }

    @Test
    fun unknownNpcTacticFailsAsRetryableUnavailable() {
        launch()
        reply = "DUEL"
        say("Начинаем схватку.")
        faces.addAll(listOf(1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        action = "UNKNOWN"
        assertThrows(StorageFailure.Unavailable::class.java) {
            run(cmd(CampaignVerb.NPC_STEP))
        }
    }
}
