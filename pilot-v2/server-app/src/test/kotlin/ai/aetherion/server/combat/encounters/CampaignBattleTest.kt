package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignBattleTest : CombatFixture() {
    private val sheet = characterInput(ClassBasis.FIGHTER).copy(
        strength = 10,
        dexterity = 10,
        armor = null,
        shield = false,
    ).build(TrialHero("p1", "Renamed hero", ClassBasis.FIGHTER, "Different world"))
    private val battle = CampaignBattle(
        catalog,
        DicePort { die ->
            thrown.add(die.value)
            faces.removeFirst()
        },
    )

    private fun begin(vararg rolls: Int): BattleOutcome {
        faces.addAll(rolls.toList())
        return battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
    }

    @Test
    fun declaredTieOrderPutsHeroFirstAndReplaysWithoutLiveDice() {
        val start = begin(10, 10)
        assertEquals("p1", start.next)
        assertEquals(listOf(20, 20), thrown)
        assertEquals(30.0, start.actor.movementLeft)
        val saved = trialJson.readValue(trialJson.writeValueAsBytes(start.journal), BattleJournal::class.java)
        assertEquals(start, battle.resume(sheet, saved))
        assertEquals(listOf(20, 20), thrown)
        assertEquals(
            setOf(
                "next", "reaction", "ended", "round", "distance", "canAct", "canMove", "hit", "damage", "dice", "legal", "outcome",
                "movementLeft", "stepOptions", "duelOffset",
            ),
            start.view.keys,
        )
    }

    @Test
    fun ordinaryUnarmedStrikeSpendsOneActionAndCriticalDoesNotDoubleFlatDamage() {
        val start = begin(20, 1)
        faces.add(20)
        val hit = battle.act(sheet, start.journal, BattleOrder.STRIKE)
        assertEquals(true, hit.view["hit"])
        assertEquals(1, hit.view["damage"])
        assertEquals(0, hit.actor.resources.single { it.pool == Pool.ACTION }.left)
        assertEquals(listOf(20, 20, 20), thrown)
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, hit.journal, BattleOrder.STRIKE) }
        assertEquals(listOf(20, 20, 20), thrown)
        val npc = battle.act(sheet, hit.journal, BattleOrder.END_TURN)
        assertEquals("npc", npc.next)
        val next = battle.act(sheet, npc.journal, BattleOrder.END_TURN)
        assertEquals(1, next.actor.resources.single { it.pool == Pool.ACTION }.left)
        assertEquals(2, next.view["round"])
    }

    @Test
    fun movementPausesBeforeCrossingAndDeclinePreservesReaction() {
        val start = begin(20, 1)
        val paused = battle.act(sheet, start.journal, BattleOrder.RETREAT)
        assertTrue(paused.reaction)
        assertEquals("npc", paused.next)
        assertEquals(5, paused.view["distance"])
        assertEquals(30.0, paused.actor.movementLeft)
        val reloaded = battle.resume(sheet, trialJson.readValue(trialJson.writeValueAsBytes(paused.journal), BattleJournal::class.java))
        assertEquals(paused, reloaded)
        val moved = battle.act(sheet, reloaded.journal, BattleOrder.DECLINE)
        assertFalse(moved.reaction)
        assertEquals(10, moved.view["distance"])
        assertEquals(25.0, moved.actor.movementLeft)
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, moved.journal, BattleOrder.STRIKE) }
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun acceptedHeroOpportunityAttackSurvivesRestartAndConsumesReactionExactlyOnce() {
        val start = begin(20, 1)
        val npc = battle.act(sheet, start.journal, BattleOrder.END_TURN)
        val paused = battle.act(sheet, npc.journal, BattleOrder.RETREAT)
        assertEquals("p1", paused.next)
        val declined = battle.act(sheet, paused.journal, BattleOrder.DECLINE)
        assertEquals(1, declined.actor.resources.single { it.pool == Pool.REACTION }.left)
        assertEquals(listOf(20, 20), thrown)
        faces.add(17)
        val moved = battle.act(sheet, paused.journal, BattleOrder.ACCEPT)
        assertEquals(0, moved.actor.resources.single { it.pool == Pool.REACTION }.left)
        assertEquals(1, moved.view["damage"])
        assertEquals(10, moved.view["distance"])
        assertEquals(moved, battle.resume(sheet, moved.journal))
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, moved.journal, BattleOrder.ACCEPT) }
        val ready = battle.act(sheet, moved.journal, BattleOrder.END_TURN)
        assertEquals(1, ready.actor.resources.single { it.pool == Pool.REACTION }.left)
    }

    @Test
    fun disengageSpendsActionAndAllowsBothMovementDirectionsWithoutForcedDecline() {
        val start = begin(20, 1)
        val safe = battle.act(sheet, start.journal, BattleOrder.DISENGAGE)
        val away = battle.act(sheet, safe.journal, BattleOrder.RETREAT)
        assertFalse(away.reaction)
        assertEquals(10, away.view["distance"])
        val back = battle.act(sheet, away.journal, BattleOrder.APPROACH)
        assertEquals(5, back.view["distance"])
        assertEquals(20.0, back.actor.movementLeft)
        assertEquals(0, back.actor.resources.single { it.pool == Pool.ACTION }.left)
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun npcRunsOnlyExplicitOrdersAndMayAgreeToTruceOnItsTurn() {
        val start = begin(1, 20)
        assertEquals("npc", start.next)
        assertEquals(2, thrown.size)
        faces.add(20)
        val struck = battle.act(sheet, start.journal, BattleOrder.STRIKE)
        assertEquals(sheet.maximumHp.value - 1, struck.actor.currentHp)
        assertFalse(struck.ended)
        val peace = battle.act(sheet, struck.journal, BattleOrder.TRUCE)
        assertTrue(peace.ended)
        assertEquals("TRUCE", peace.view["outcome"])
        assertEquals(emptyList<String>(), peace.view["legal"])
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, peace.journal, BattleOrder.END_TURN) }
    }
}
