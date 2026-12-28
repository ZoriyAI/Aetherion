package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyBattleHandsReplayTest : PartyTacticsFixture() {
    private fun paladinParty(block: (CampaignBattle, CampaignSessionV2, PartyResult) -> Unit) {
        start()
        withParty { engine, original, before ->
            val group = original.base.story.group
            val people = group.heroes.map { if (it.seat == "p1") it.copy(basis = ClassBasis.PALADIN) else it }
            val input = characterInput(ClassBasis.PALADIN).copy(armor = null, shield = false)
            val story = original.base.story.copy(group = group.copy(heroes = people))
            val game = original.copy(base = original.base.copy(story = story, sheets = original.base.sheets + ("p1" to input)))
            val sheet = game.sheet(engine.armorTable, "p1")
            val heroes = before.journal.challenge.heroes.map {
                if (it.initial.hero == "p1") it.copy(initial = ActorRuntimeState.fresh(sheet).copy(currentHp = 1)) else it
            }
            val log = before.journal.copy(challenge = before.journal.challenge.copy(heroes = heroes))
            val npc = engine.group.resume(game, log)
            val ready = engine.group.act(game, npc, "END_TURN")
            assertEquals("p1", ready.frame.next.raw)
            block(engine, game, ready)
        }
    }

    @Test
    fun typedDecisionReplaysExactlyWithoutDiceAndStaleFrameOrOwnerCannotSpend() = paladinParty { engine, game, before ->
        val choice = HandsChoice("p1", 2, false)
        assertFalse("LAY_ON_HANDS" in before.legal)
        val after = engine.group.act(game, before, "LAY_ON_HANDS", hands = choice)
        assertEquals(3, after.actors.getValue("p1").currentHp)
        assertEquals(2, after.frame.healed)
        assertEquals(3, after.actors.getValue("p1").resources.single { it.pool == Pool.LAY_ON_HANDS }.left)
        assertEquals(before.actors.getValue("p2"), after.actors.getValue("p2"))
        assertTrue(after.journal.decisions.last().rolls.isEmpty())
        val saved = trialJson.readValue(trialJson.writeValueAsBytes(after.journal), PartyJournal::class.java)
        assertEquals(after, engine.group.resume(game, saved))
        assertThrows(IllegalArgumentException::class.java) { engine.group.act(game, after, "LAY_ON_HANDS", hands = choice) }
        val stale = before.copy(frame = after.frame)
        assertThrows(IllegalArgumentException::class.java) { engine.group.act(game, stale, "LAY_ON_HANDS", hands = choice) }
        val step = after.journal.decisions.last()
        val prefix = after.journal.decisions.dropLast(1)
        assertThrows(IllegalArgumentException::class.java) { choice.copy(target = "npc") }
        val invalid = listOf(
            step.copy(owner = "p2"),
            step.copy(key = "END_TURN"),
            step.copy(hands = null),
            step.copy(sneakOffer = true),
            step.copy(rolls = listOf(ThrownFace(20, 1))),
            step.copy(hands = choice.copy(target = "p4")),
        )
        invalid.forEach { decision ->
            assertThrows(IllegalArgumentException::class.java) { engine.group.resume(game, saved.copy(decisions = prefix + decision)) }
        }
        assertTrue(faces.isEmpty())
    }
}
