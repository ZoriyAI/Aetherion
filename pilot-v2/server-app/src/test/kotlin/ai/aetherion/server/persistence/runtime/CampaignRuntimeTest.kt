package ai.aetherion.server

import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignRuntimeTest : CampaignRuntimeFixture() {
    @Test
    fun shortRestRequiresAConfirmedWindowAndRetryConsumesNoExtraDie() {
        launch()
        say("Передохну час")
        assertEquals(0L, run()["minute"])
        send(CampaignVerb.CANCEL)
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.REST_SPEND) }
        say("Теперь отдыхаю")
        assertEquals(60L, send(CampaignVerb.CONFIRM)["minute"])
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.PASS, mapOf("next" to "p2")) }
        faces.add(3)
        val spend = cmd(CampaignVerb.REST_SPEND)
        val spent = send(CampaignVerb.REST_SPEND)
        assertEquals(spent, run(spend))
        assertEquals(spent, run())
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.REST_SPEND) }
        send(CampaignVerb.REST_FINISH)
        assertThrows(StorageFailure.Conflict::class.java) { run(spend) }
        reply = "LONG"
        say("Сплю восемь часов")
        val started = send(CampaignVerb.CONFIRM)
        assertEquals(60L, started["minute"])
        assertEquals(emptyList<Int>(), (started["runtime"] as Map<*, *>)["availableHitDice"])
        val rested = completeLongRest()
        assertEquals(540L, rested["minute"])
        assertEquals(listOf(10), (rested["runtime"] as Map<*, *>)["availableHitDice"])
        assertThrows(ai.aetherion.domain.StorageFailure.Unavailable::class.java) { say("Сплю ещё") }
        assertEquals(rested, run())
    }

    @Test
    fun duelReplaysPausedOpportunityAndRejectsWrongOwnerWithoutAdvancing() {
        launch()
        reply = "DUEL"
        val offer = say("Вступаю в кулачный бой с Диной")
        assertNull(offer["answer"])
        assertEquals("Вступаю в кулачный бой с Диной", (offer["pending"] as HeroLine).words)
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONFIRM, mapOf("speed" to 30.5)) }
        faces.addAll(listOf(1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.BATTLE, mapOf("order" to "TRUCE")) }
        val paused = send(CampaignVerb.NPC_STEP)
        assertEquals(paused, run())
        assertEquals(true, (paused["battle"] as Map<*, *>)["reaction"])
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.NPC_STEP) }
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.BATTLE, mapOf("order" to "ACCEPT")) }
        val decline = cmd(CampaignVerb.REACT, mapOf("accept" to false))
        val after = send(CampaignVerb.REACT, mapOf("accept" to false))
        assertEquals(after, run(decline))
        assertEquals(10, (after["battle"] as Map<*, *>)["distance"])
        action = "TRUCE"
        val truce = send(CampaignVerb.NPC_STEP)
        assertEquals("TRUCE", (truce["battle"] as Map<*, *>)["outcome"])
        assertEquals(ActivityKind.DUEL, (say("Предлагаю новый поединок")["activity"] as Map<*, *>)["kind"])
        send(CampaignVerb.CANCEL)
        val closed = send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertEquals(setOf("phase", "revision", "seat"), closed.keys)
        who = "p2"
        val second = send(CampaignVerb.REVEAL)
        assertNull(second["battle"])
        assertNull(second["runtime"])
    }

    @Test
    fun savedInjuryFlowsThroughSpeechTacticalChoiceAndHealing() {
        launch()
        reply = "DUEL"
        val full = (say("Бой без оружия")["runtime"] as Map<*, *>)["currentHp"] as Int
        faces.addAll(listOf(19, 1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 35))
        val proposed = say("Делаю шаг назад")
        assertEquals(NarrationKind.ASK, (proposed["answer"] as Narration).kind)
        assertEquals(proposed, run())
        val pause = send(CampaignVerb.BATTLE, mapOf("order" to "RETREAT"))
        assertEquals("npc", (pause["battle"] as Map<*, *>)["next"])
        action = "ACCEPT"
        val strike = send(CampaignVerb.NPC_STEP)
        assertEquals(full - 1, (strike["runtime"] as Map<*, *>)["currentHp"])
        assertTrue(faces.isEmpty())
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        action = "TRUCE"
        send(CampaignVerb.NPC_STEP)
        reply = "SHORT"
        say("Отдыхаю")
        send(CampaignVerb.CONFIRM)
        faces.add(7)
        assertEquals(1, (send(CampaignVerb.REST_SPEND)["rest"] as Map<*, *>)["healed"])
        send(CampaignVerb.REST_FINISH)
        assertEquals(full, (run()["runtime"] as Map<*, *>)["currentHp"])
    }

    @Test
    fun v1ReadIsNonMutatingAndNextCommandKeepsPinAndReceipts() {
        val old = CampaignSessionV1.draft(group, gm).copy(
            phase = CampaignPhase.PLAY,
            sheets = mapOf("p1" to sheet),
            receipts = listOf("a".repeat(32)),
        )
        val save = CampaignSave(base, 1, "campaign-v1", pin, 1, trialJson.writeValueAsString(old))
        useStore { store -> store.transaction { it.save(save, null) } }
        assertEquals(1L, run()["revision"])
        useStore { assertEquals(save, it.load(base)) }
        revision = 1
        reply = "RULE"
        val result = say("Читаю неподдерживаемое заклинание")
        assertNull(result["plan"])
        assertNull(result["activity"])
        useStore {
            val migrated = requireNotNull(it.load(base))
            assertEquals("campaign-v5", migrated.engineVersion)
            assertEquals(pin, migrated.pin)
            assertEquals(old.receipts, CampaignDelta.decodeCurrent(migrated.payload).base.receipts.take(1))
        }
    }
}
