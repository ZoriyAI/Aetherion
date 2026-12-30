package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignSecondWindHealingTest : CampaignSecondWindFixture() {
    @Test
    fun woundFromCompletedDuelHealsBetweenEncountersAndClampsToMaximum() {
        launch()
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
        val injured = saved().actor()
        assertEquals(injured.maxHp - 1, injured.currentHp)
        faces.add(10)
        wind()
        assertEquals(injured.maxHp, saved().actor().currentHp)
        assertEquals(10, saved().windResult?.face)
        assertEquals(1, saved().windResult?.healed)
        assertEquals(1, storedWind()?.left)
        assertTrue(faces.isEmpty())
        assertHistoryRestores()
    }

    @Test
    fun heroWithoutTheFeatureGetsNeitherImplicitPoolNorSecondWindCommand() {
        val wizard = group.copy(heroes = group.heroes.map { it.copy(basis = ClassBasis.WIZARD) })
        send(CampaignVerb.CREATE, wizard)
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, characterInput(ClassBasis.WIZARD).copy(armor = null, shield = false))
        assertNull(storedWind())
        val pools = (run()["runtime"] as Map<*, *>)["resources"] as List<*>
        assertFalse(pools.map { it as Map<*, *> }.any { it["pool"] == Pool.SECOND_WIND.name })
        assertFalse(run().containsKey("canSecondWind"))
        faces.add(5)
        assertRejected(CampaignVerb.valueOf("SECOND_WIND"))
        assertEquals(listOf(5), faces.toList())
        assertHistoryRestores()
    }
}
