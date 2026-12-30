package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignGrowthReplayTest : CampaignPartyFixture() {
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.ADVANCEMENT) """{"event":1}""" else super.gm.propose(role, context)
    }

    private fun grow(choice: String) = send(CampaignVerb.GROWTH, mapOf("decision" to choice))

    @Test
    fun aDuelKeepsTheOriginalSheetAndItsWoundWhenTheHeroAdvances() {
        assemble(1)
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(19, 1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        send(CampaignVerb.BATTLE, mapOf("order" to "RETREAT"))
        npc("ACCEPT")
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        val end = npc("TRUCE")
        val before = saved()
        assertEquals(1, before.actor().maxHp - before.actor().currentHp)
        grow("REVIEW")
        val levelled = grow("FIXED")
        assertEquals(levelled, run())
        val after = saved()
        assertEquals(setOf("p1"), after.growth?.prior)
        assertEquals(before.battle, after.battle)
        assertEquals(before.residents, after.residents)
        assertEquals(1, after.actor().maxHp - after.actor().currentHp)
        assertTrue(after.actor().maxHp > before.actor().maxHp)
        assertEquals(end["battle"], levelled["battle"])
        assertTrue(faces.isEmpty())
    }

    @Test
    fun previousPartyCastUsesTheOldCapacityAfterBothHeroesAdvance() {
        assemble(cast = true)
        invite()
        reveal("p2")
        faces.addAll(listOf(14, 10, 20, 19))
        join()
        npc("STRIKE:p2")
        npc("END_TURN")
        reveal("p1")
        faces.addAll(listOf(3, 4))
        send(CampaignVerb.BATTLE, mapOf("order" to "CURE:p2"))
        assertThrows(IllegalArgumentException::class.java) { grow("REVIEW") }
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        reveal("p2")
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        npc("TRUCE")
        val before = saved()
        grow("REVIEW")
        grow("FIXED")
        send(CampaignVerb.PASS, mapOf("next" to "p1"))
        reveal("p1")
        faces.add(5)
        val earned = grow("ROLL")
        assertEquals(earned, run())
        val after = saved()
        assertEquals(setOf("p1", "p2"), after.growth?.prior)
        assertEquals(before.party, after.party)
        assertEquals(before.residents, after.residents)
        val slot = after.actor().slots.single()
        assertEquals(3, slot.maximum)
        assertEquals(1, slot.used)
        assertTrue(faces.isEmpty())
    }
}
