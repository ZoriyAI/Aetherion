package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignModelFaultBoundaryTest : CampaignRuntimeFixture() {
    private var rawTactic: String? = null

    override val gm = StoryPort { role, context ->
        if (role == StoryRole.TACTIC && rawTactic != null) {
            requireNotNull(rawTactic)
        } else {
            super.gm.propose(role, context)
        }
    }

    @Test
    fun malformedHeroTacticJsonFailsAsRetryableUnavailableWithoutSpendingAction() {
        launch()
        reply = "DUEL"
        say("Начинаем схватку.")
        faces.addAll(listOf(20, 1))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        val before = run()
        rawTactic = """{"action":"STRIKE"}"""
        assertThrows(StorageFailure.Unavailable::class.java) {
            say("Бью наугад.")
        }
        val after = run()
        assertEquals(before["revision"], after["revision"])
        val battle = requireNotNull(after["battle"] as? Map<*, *>)
        assertFalse(battle["ended"] as Boolean)
        assertEquals("p1", battle["next"])
        val runtime = requireNotNull(after["runtime"] as? Map<*, *>)
        val resources = runtime["resources"] as List<*>
        val actionPool = resources.map { it as Map<*, *> }.single { it["pool"] == "ACTION" }
        assertEquals(1, actionPool["left"])
    }

    @Test
    fun malformedNpcTacticJsonFailsAsRetryableUnavailableAndPreservesSave() {
        launch()
        reply = "DUEL"
        say("Начинаем схватку.")
        faces.addAll(listOf(1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        val before = run()
        rawTactic = "{broken-json"
        assertThrows(StorageFailure.Unavailable::class.java) {
            run(cmd(CampaignVerb.NPC_STEP))
        }
        assertEquals(before, run())
    }

    @Test
    fun foreignAndNonexistentHeroTacticOrdersReturnSafeAskWithoutSpendingAction() {
        launch()
        reply = "DUEL"
        say("Начинаем схватку.")
        faces.addAll(listOf(20, 1))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        for (bad in listOf("FLY", "TRUCE", "WEAPON")) {
            rawTactic = """{"order":"$bad"}"""
            val after = say("Пробую нестандартный приём $bad.")
            val answer = requireNotNull(after["answer"] as? Narration)
            assertEquals(NarrationKind.ASK, answer.kind)
            val runtime = requireNotNull(after["runtime"] as? Map<*, *>)
            val resources = runtime["resources"] as List<*>
            val actionPool = resources.map { it as Map<*, *> }.single { it["pool"] == "ACTION" }
            assertEquals(1, actionPool["left"])
        }
    }
}
