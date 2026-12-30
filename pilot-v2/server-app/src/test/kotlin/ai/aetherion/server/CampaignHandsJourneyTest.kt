package ai.aetherion.server

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal abstract class CampaignHandsFixture : CampaignSecondWindFixture() {
    protected fun start(strength: Int = 16) {
        val company = group.copy(heroes = group.heroes.map { it.copy(basis = ClassBasis.PALADIN) })
        send(CampaignVerb.CREATE, company)
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, characterInput(ClassBasis.PALADIN).copy(strength = strength, armor = null, shield = false))
    }

    protected fun left() = ((run()["runtime"] as Map<*, *>)["resources"] as List<*>)
        .map { it as Map<*, *> }.single { it["pool"] == "LAY_ON_HANDS" }["left"]

    protected fun points(amount: Int) = mapOf("target" to "p1", "points" to amount, "cleanse" to false)

    protected fun finishDuelWithWound() {
        reply = "DUEL"
        say("Вызываю Дину на поединок без оружия.")
        faces.addAll(listOf(19, 1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 35))
        send(CampaignVerb.BATTLE, mapOf("order" to "RETREAT"))
        action = "ACCEPT"
        send(CampaignVerb.NPC_STEP)
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        action = "TRUCE"
        send(CampaignVerb.NPC_STEP)
    }
}

internal class CampaignHandsJourneyTest : CampaignHandsFixture() {
    @Test
    fun woundedPaladinChoosesPaymentAndRecoversOnlyAfterLongRest() {
        start()
        assertEquals(5, left())
        finishDuelWithWound()
        val hurt = saved().actor()
        assertEquals(hurt.maxHp - 1, hurt.currentHp)
        val request = cmd(CampaignVerb.valueOf("LAY_ON_HANDS"), points(2))
        val calls = modelCalls.toList()
        val healed = run(request)
        revision++
        assertEquals(healed, run(request))
        assertEquals(3, left())
        assertEquals(hurt.maxHp, saved().actor().currentHp)
        assertEquals(hurt.slots, saved().actor().slots)
        assertEquals(1, (healed["handsResult"] as Map<*, *>)["healed"])
        assertEquals(healed["handsResult"], send(CampaignVerb.CONTINUE)["handsResult"])
        assertEquals(calls, modelCalls)
        assertTrue(faces.isEmpty())
        assertThrows(StorageFailure.Conflict::class.java) { run(request) }
        reply = "SHORT"
        say("Остановлюсь на час отдыха.")
        send(CampaignVerb.CONFIRM)
        send(CampaignVerb.REST_FINISH)
        assertEquals(3, left())
        reply = "LONG"
        say("Ложусь отдыхать до утра.")
        send(CampaignVerb.CONFIRM)
        completeLongRest()
        assertEquals(5, left())
        assertHistoryRestores()
    }

    @Test
    fun choiceAndReceiptDoNotCrossThePhoneCoverAndGrowthKeepsDebt() {
        start()
        assertTrue("layOnHands" in run())
        send(CampaignVerb.valueOf("LAY_ON_HANDS"), points(4))
        assertEquals(1, left())
        say("Поднимаю сигнальный флаг у причала.")
        send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
        send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED"))
        assertEquals(6, left())
        val cover = send(CampaignVerb.PASS, mapOf("next" to "p2"))
        assertFalse("layOnHands" in cover || "handsResult" in cover || "runtime" in cover)
        who = "p2"
        send(CampaignVerb.REVEAL)
        send(CampaignVerb.SHEET, characterInput(ClassBasis.PALADIN).copy(armor = null, shield = false))
        assertEquals(5, left())
        assertFalse("handsResult" in run())
        send(CampaignVerb.valueOf("LAY_ON_HANDS"), points(1))
        assertEquals(4, left())
        assertHistoryRestores()
    }

    @Test
    fun healingAnOpponentAfterTrucePreservesTheRecordedBattle() {
        start(strength = 10)
        reply = "DUEL"
        say("Вызываю Дину на поединок без оружия.")
        faces.addAll(listOf(19, 1, 18))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 35))
        send(CampaignVerb.BATTLE, mapOf("order" to "STRIKE"))
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        action = "TRUCE"
        send(CampaignVerb.NPC_STEP)
        val before = saved()
        val key = ResidentKey.OPENING
        val hurt = before.residents.memories.getValue(key).health
        assertEquals(hurt.maxHp - 1, hurt.hp)
        val treatment = points(2) + ("target" to key.instance)
        send(CampaignVerb.LAY_ON_HANDS, treatment)
        send(CampaignVerb.CONTINUE)
        val healed = saved()
        assertEquals(3, left())
        assertEquals(before.battle, healed.battle)
        assertEquals(mapOf(key to 1), healed.aftercare)
        assertEquals(hurt.maxHp, healed.residents.memories.getValue(key).health.hp)
        assertHistoryRestores()
        say("Снова вызываю Дину на поединок без оружия.")
        faces.addAll(listOf(19, 1))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 35))
        assertEquals(null, saved().aftercare)
        assertEquals(hurt.maxHp, saved().battle?.residentHp)
    }
}

internal class CampaignHandsReplayTest : CampaignHandsFixture() {
    /** Reopens SQLite for each command so a capped HP value cannot conceal duplicate recovery after reload. */
    @Test
    fun partialHealingRetryAfterReopenPreservesHpPaymentRevisionAndSingleEvent() {
        start()
        repeat(3) { finishDuelWithWound() }
        val before = saved()
        val hurt = before.actor()
        assertEquals(hurt.maxHp - 3, hurt.currentHp)
        assertEquals(5, left())
        val eventsBefore = history()
        val calls = modelCalls.toList()
        val request = cmd(CampaignVerb.LAY_ON_HANDS, points(1))

        val healed = run(request)
        revision++
        val committed = saved()
        val events = history()
        assertEquals(hurt.currentHp + 1, committed.actor().currentHp)
        assertTrue(committed.actor().currentHp + 1 < hurt.maxHp)
        assertEquals(4, left())
        assertEquals(before.base.revision + 1, committed.base.revision)
        assertEquals(eventsBefore.size + 1, events.size)
        assertEquals(1, events.count { it.operation == request.operation })
        assertEquals(1, (healed["handsResult"] as Map<*, *>)["healed"])
        assertHistoryRestores()

        // run, saved and history each open a fresh storage adapter rather than reuse an in-memory owner.
        assertEquals(healed, run())
        repeat(2) {
            assertEquals(healed, run(request))
            assertEquals(committed, saved())
            assertEquals(4, left())
            assertEquals(events, history())
            assertHistoryRestores()
        }
        assertEquals(calls, modelCalls)
        assertTrue(faces.isEmpty())
    }
}
