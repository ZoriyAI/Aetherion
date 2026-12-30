package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class FightingStyleReplayTest : CampaignPartyFixture() {
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.ADVANCEMENT) """{"event":1}""" else super.gm.propose(role, context)
    }

    @Test
    fun completedDuelReplaysWithOriginalDefenseAfterStyleChangesAndStorageReopens() {
        send(CampaignVerb.CREATE, group.copy(heroes = listOf(group.heroes.first())))
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, characterInput(ClassBasis.FIGHTER).copy(fightingStyle = FightingStyle.DEFENSE))
        say("Вызываю Дину на поединок")
        faces.addAll(listOf(19, 1, 20))
        send(CampaignVerb.CONFIRM, mapOf("speed" to 30))
        send(CampaignVerb.BATTLE, mapOf("order" to "RETREAT"))
        npc("ACCEPT")
        send(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        val ended = npc("TRUCE")
        val old = saved()
        send(CampaignVerb.GROWTH, mapOf("decision" to "REVIEW"))
        val next = send(CampaignVerb.GROWTH, mapOf("decision" to "FIXED", "fightingStyle" to "GREAT_WEAPON_FIGHTING"))
        assertEquals(ended["battle"], next["battle"])
        assertEquals(next, run())
        val current = saved()
        assertEquals(old.battle, current.battle)
        assertEquals(old.residents, current.residents)
        assertEquals(old.base.sheets, current.base.sheets)
        assertEquals(old.actor().armorClass - 1, current.actor().armorClass)
        assertEquals(old.actor().maxHp - old.actor().currentHp, current.actor().maxHp - current.actor().currentHp)
        assertEquals(setOf("p1"), current.growth?.prior)
        assertEquals(emptyMap<String, LevelGain>(), current.replayContext().growth?.gains)
        assertTrue(faces.isEmpty())
    }
}
