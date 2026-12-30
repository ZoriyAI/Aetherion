package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Real party and duel movement windows suspend the free slot exchange before it can pay. */
internal class CampaignFontPauseTest : CampaignBattleFontFixture() {
    @Test
    fun opportunityWindowRetainsPriorityOverFontInBothBattleAdapters() {
        val sheet = fifth(ClassBasis.BARD)
        val initial = spent(frame(sheet), sheet, 0)
        val field = field(sheet, initial)
        val waiting = field.play(initial, "RETREAT:${firstResident.raw}", DicePort { error("Retreat must not roll") }, null, null)
        assertTrue(waiting.reacting)
        assertFalse(field.legal(waiting).any { it.isFontOrder() })
        assertThrows(IllegalArgumentException::class.java) {
            field.play(waiting, "FONT_OF_INSPIRATION:1", DicePort { error("Rejected Font must not roll") }, null, null)
        }
        assertEquals(initial.state.fighters.getValue(sheet.hero).actor.slots, waiting.state.fighters.getValue(sheet.hero).actor.slots)
        assertEquals(emptyList<Int>(), thrown)
        val battle = CampaignBattle(catalog, DicePort { faces.removeFirst() })
        val actor = ActorRuntimeState.fresh(sheet).withClassCounters(sheet).let { unit ->
            unit.copy(resources = unit.resources.map { if (it.pool == Pool.BARDIC_INSPIRATION) it.copy(left = 0) else it })
        }
        faces.addAll(listOf(20, 1))
        val duel = battle.start(sheet, actor, 30)
        val duelWaiting = battle.act(sheet, duel.journal, BattleOrder.RETREAT)
        assertTrue(duelWaiting.reaction)
        assertFalse(legal(duelWaiting).any { it is String && it.isFontOrder() })
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, duelWaiting.journal, BattleOrder.FONT_FIRST) }
        assertEquals(duel.actor.slots, duelWaiting.actor.slots)
        assertTrue(faces.isEmpty())
    }
}
