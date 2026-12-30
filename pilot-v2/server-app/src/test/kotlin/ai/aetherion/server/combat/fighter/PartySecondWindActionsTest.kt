package ai.aetherion.server

import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Counter
import ai.aetherion.rules.DeathTrack
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.Trigger
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartySecondWindActionsTest : PartyBattleActionsFixture() {
    @Test
    fun bonusOnlyRecoveryPreservesOtherParticipantsAndCeasefireAndClearsOldResults() {
        val fighter = sheet("p1", ClassBasis.FIGHTER)
        val start = frame(fighter).withUnit(fighter.hero) {
            it.tweaked(
                actor = ActorStateCodec.restore(it.actor.id, HitPoints(1), it.actor.maxHp),
                resources = it.resources + (Resource(Pool.ACTION) to Counter(0, 1)),
            )
        }.copy(hit = true, damage = 9, willing = setOf(firstResident))
        val actions = actions(fighter)
        assertTrue("SECOND_WIND" in actions.legal(start))
        assertFalse("SECOND_WIND:p2" in actions.legal(start))
        faces.add(4)
        val healed = actions.apply(start.afterOrder("SECOND_WIND"), "SECOND_WIND")
        val actor = healed.state.fighters.getValue(fighter.hero)
        assertEquals(6, actor.actor.hp.value)
        assertEquals(5, healed.healed)
        assertNull(healed.hit)
        assertNull(healed.damage)
        assertNull(healed.spellSave)
        assertEquals(start.willing, healed.willing)
        assertEquals(0, actor.resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(0, actor.resources.getValue(Resource(Pool.BONUS_ACTION)).left)
        assertEquals(1, actor.resources.getValue(Resource(Pool.REACTION)).left)
        assertEquals(1, actor.resources.getValue(Resource(Pool.SECOND_WIND)).left)
        assertEquals(start.state.fighters - fighter.hero, healed.state.fighters - fighter.hero)
        assertEquals(listOf(10), thrown)
        assertThrows(IllegalArgumentException::class.java) { actions.apply(healed, "SECOND_WIND") }
        assertThrows(IllegalArgumentException::class.java) { actions.apply(start, "SECOND_WIND:p2") }
        assertEquals(listOf(10), thrown)
    }

    @Test
    fun fullHpAndMissingHistoricalCounterAreLegalButZeroCounterOrSpentBonusAreNot() {
        val fighter = sheet("p1", ClassBasis.FIGHTER)
        val start = frame(fighter).withUnit(fighter.hero) { it.tweaked(resources = it.resources - Resource(Pool.SECOND_WIND)) }
        val actions = actions(fighter)
        assertTrue("SECOND_WIND" in actions.legal(start))
        faces.add(10)
        val healed = actions.apply(start, "SECOND_WIND")
        assertEquals(0, healed.healed)
        assertEquals(fighter.maximumHp.value, healed.state.fighters.getValue(fighter.hero).actor.hp.value)
        for ((pool, maximum) in listOf(Pool.SECOND_WIND to 2, Pool.BONUS_ACTION to 1)) {
            val empty = start.withUnit(fighter.hero) { it.tweaked(resources = it.resources + (Resource(pool) to Counter(0, maximum))) }
            assertFalse("SECOND_WIND" in actions.legal(empty))
            assertThrows(IllegalArgumentException::class.java) { actions.apply(empty, "SECOND_WIND") }
        }
        assertEquals(listOf(10), thrown)
    }

    @Test
    fun pendingDeadIncapacitatedNonFightersAndNpcsCannotSpendWind() {
        val fighter = sheet("p1", ClassBasis.FIGHTER)
        val start = frame(fighter)
        val actions = actions(fighter)
        val trigger = Trigger(fighter.hero, firstResident, TurnId("pending"))
        val pending = engine.apply(start.state, trigger, Effect.OpenReactionWindow(Effect.Heal(1)))
        val dead = start.withUnit(fighter.hero) {
            it.tweaked(actor = ActorStateCodec.restore(it.actor.id, HitPoints(0), it.actor.maxHp), death = DeathTrack(dead = true))
        }
        val unconscious = start.withUnit(fighter.hero) { it.tweaked(conditions = setOf(Condition.UNCONSCIOUS)) }
        val unable = start.withUnit(fighter.hero) { it.tweaked(conditions = setOf(Condition.INCAPACITATED)) }
        val npc = start.withUnit(firstResident) { it.tweaked(resources = it.resources + (Resource(Pool.SECOND_WIND) to Counter(2, 2))) }
            .let { it.copy(order = it.order.copy(index = 2)) }
        val candidates = listOf(
            start.copy(state = pending),
            start.copy(state = start.state.copy(awaitingConcentration = trigger)),
            start.copy(deathSaveDue = true),
            start.copy(truce = true),
            dead,
            unconscious,
            unable,
            npc,
        )
        candidates.forEach {
            assertFalse("SECOND_WIND" in actions.legal(it))
            assertThrows(IllegalArgumentException::class.java) { actions.apply(it, "SECOND_WIND") }
        }
        assertFalse("SECOND_WIND" in actions().legal(frame()))
        assertEquals(emptyList<Int>(), thrown)
    }
}
