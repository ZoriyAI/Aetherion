package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignHandsGuardTest : CampaignSecondWindFixture() {
    private val hands = CampaignVerb.LAY_ON_HANDS
    private val one = mapOf("target" to "p1", "points" to 1, "cleanse" to false)

    private fun paladin() {
        send(CampaignVerb.CREATE, group.copy(heroes = group.heroes.map { it.copy(basis = ClassBasis.PALADIN) }))
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, characterInput(ClassBasis.PALADIN).copy(armor = null, shield = false))
    }

    @Test
    fun negativeUtteranceAndTimingQuestionDoNotOpenNegotiationOrConsumeAnything() {
        paladin()
        reply = "DUEL"
        say("Вызываю Дину на поединок.")
        faces.addAll(listOf(19, 1))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 35))
        val before = saved()
        val calls = modelCalls.toList()
        action = "TRUCE"
        say("Я не хочу сейчас использовать Возложение рук.")
        val line = HeroLine("p1", MoveKind.FREE, null, "Can I attack after Lay on Hands?")
        send(CampaignVerb.SPEAK, mapOf("confirmed" to true, "line" to line, "promptLocale" to "EN"))
        assertEquals(true, saved().base.answer?.reply?.contains("Bonus Action"))
        action = "PARLEY:resident:opening"
        say("Завершаю ход.")
        val after = saved()
        assertEquals(before.battle, after.battle)
        assertEquals(before.actors, after.actors)
        assertNull(after.parleys?.pending)
        assertEquals(calls, modelCalls)
        assertEquals(NarrationKind.ASK, after.base.answer?.kind)
        assertEquals(true, after.base.answer?.reply?.contains("завершить ход", ignoreCase = true))
        assertFalse(line.copy(words = "I do not end my turn").endTurnOnly())
        assertFalse(line.copy(words = "Дина, я завершаю ход. Сдаёшься?").endTurnOnly())
        assertHistoryRestores()
    }

    @Test
    fun foreignPoolCannotBeSmuggledOntoAFighterAndClassCannotBeSelectedBySpeech() {
        launch()
        assertFalse("layOnHands" in run())
        assertRejected(hands, one)
        val ordinary = growthSheet(ClassBasis.FIGHTER)
        val fighter = ActorRuntimeState.fresh(ordinary)
        fighter.toCombatant(ordinary)
        val wrong = fighter.copy(resources = fighter.resources + RuntimePool(Pool.LAY_ON_HANDS, 5, 5))
        assertThrows(IllegalArgumentException::class.java) { wrong.toCombatant(ordinary) }
    }

    @Test
    fun noSpendingForBadValuesPendingChecksOrFullCostCleanseOfHealthyTarget() {
        paladin()
        listOf<Any?>(0, "1", -1, 0.1, 6, true, null, Long.MAX_VALUE).forEach {
            assertRejected(hands, one + ("points" to it))
        }
        assertRejected(hands, one + ("target" to "p2"))
        assertRejected(hands, one + ("target" to "resident:third"))
        assertRejected(hands, one + ("cleanse" to "false"))
        assertRejected(hands, one + ("spent" to 0))
        assertRejected(hands, mapOf("target" to "p1", "points" to 0, "cleanse" to true))
        beginCheck()
        assertFalse("layOnHands" in run())
        assertRejected(hands, one)
        assertHistoryRestores()
    }
}
