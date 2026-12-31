package ai.aetherion.server

import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** A saved pre-boundary solo journal keeps its recorded commands and dice instead of entering the new route selector. */
internal class LegacyBardicDuelReplayTest : CombatFixture() {
    @Test
    fun oldSoloMissReplaysAndContinuesWithoutAnotherDieOrJournalConversion() {
        val sheet = characterInput(ClassBasis.FIGHTER).copy(strength = 10, dexterity = 10, armor = null, shield = false)
            .build(TrialHero("p1", "Renamed hero", ClassBasis.FIGHTER, "Different world"))
        val battle = CampaignBattle(
            catalog,
            DicePort { die ->
                thrown.add(die.value)
                faces.removeFirst()
            },
        )
        faces.addAll(listOf(20, 1, 6))
        val initial = battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
        val missed = battle.act(sheet, initial.journal, BattleOrder.STRIKE)
        val legacy = missed.journal.copy(firstHitFrom = null)
        val bytes = trialJson.writeValueAsBytes(legacy)
        val stored = trialJson.readValue(bytes, BattleJournal::class.java)
        val restored = battle.resume(sheet, stored)
        assertEquals(false, restored.view["hit"])
        assertEquals(listOf(ThrownFace(20, 6)), restored.journal.decisions.single().rolls)
        assertArrayEquals(bytes, trialJson.writeValueAsBytes(restored.journal))
        assertNull(restored.frame.pendingBardic)
        val continued = battle.act(sheet, stored, BattleOrder.END_TURN)
        assertEquals("npc", continued.next)
        assertEquals(stored.decisions.single(), continued.journal.decisions.first())
        assertEquals(continued, battle.resume(sheet, continued.journal))
        assertEquals(listOf(20, 20, 20), thrown)
        assertTrue(faces.isEmpty())
    }
}
