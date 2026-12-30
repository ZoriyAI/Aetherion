package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.HitPoints
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LongRestTest : LongRestFixture() {
    @Test
    fun `full rest returns every die normal maximum slots and modelled class resources`() {
        val resting = start().sleep(360).light(120)
        val result = resting.done()
        assertEquals(20, result.combatant.actor.hp.value)
        assertEquals(20, result.combatant.actor.maxHp.value)
        assertEquals(profile.allHitDice, result.availableHitDice)
        assertEquals(0, result.combatant.actor.tempHp.value)
        assertEquals(0, result.combatant.actor.slots.single().used.value)
        for (pool in listOf(Pool.RAGE, Pool.FOCUS, Pool.CHANNEL_DIVINITY)) {
            val counter = result.combatant.resources.getValue(Resource(pool))
            assertEquals(counter.maximum, counter.left)
        }
        assertEquals(0, result.combatant.resources.getValue(Resource(Pool.REACTION)).left)
        assertEquals(RestMinute(480), result.completedAtMinute)
        assertEquals(LongRestPhase.COMPLETED, result.rest.progress.phase)
        assertThrows(IllegalArgumentException::class.java) { result.rest.done() }
    }

    @Test
    fun `completing an interrupted rest at zero hp removes only its hp derived unconsciousness`() {
        val interrupted = start().sleep(60).interrupt(owner, LongRestInterruption.DAMAGE)
        val awake = interrupted.combatant
        val fallen = awake.changeHealth(HealthChange.Damage(awake.actor.hp.value + awake.actor.tempHp.value))
        val completed = interrupted.resume(owner, interrupted.progress.now, fallen).sleep(480).done().combatant
        assertEquals(20, completed.actor.hp.value)
        assertEquals(DeathTrack(), completed.death)
        assertFalse(completed.isUnconsciousFromHp())
        assertFalse(Condition.UNCONSCIOUS in completed.conditions)
        assertTrue(Condition.PRONE in completed.conditions)
    }

    @Test
    fun `time boundaries include exact start cooldown sleep and light activity`() {
        assertThrows(IllegalArgumentException::class.java) { start(unit(0)) }
        assertThrows(IllegalArgumentException::class.java) { start().sleep(359).light(120).done() }
        assertThrows(IllegalArgumentException::class.java) { start().sleep(360).light(119).done() }
        assertThrows(IllegalArgumentException::class.java) { start().light(121) }
        val result = start().sleep(480).done()
        assertThrows(IllegalArgumentException::class.java) {
            LongRest.start(result.combatant, profile, RestMinute(1439), result.completedAtMinute)
        }
        val next = LongRest.start(result.combatant, profile, RestMinute(1440), result.completedAtMinute)
        assertEquals(0, next.progress.rested)
        assertThrows(IllegalArgumentException::class.java) {
            LongRestProfile(AbilityScore(14), HitPoints(20), listOf(d8), listOf(d8, d8))
        }
    }

    @Test
    fun `sleep is unconscious breaks concentration and waking keeps independent conditions`() {
        val other = ConditionInstance(Condition.UNCONSCIOUS, ActorId("other"), 1)
        val victim = unit().applyInstance(other)
        val asleep = start(victim).sleep(360)
        assertEquals(2, asleep.combatant.instancesOf(Condition.UNCONSCIOUS).size)
        assertTrue(asleep.combatant.actor.activeConcentrations.isEmpty())
        val awake = asleep.light(120).done().combatant
        assertEquals(setOf(other), awake.instancesOf(Condition.UNCONSCIOUS))
        assertTrue(Condition.PRONE in awake.conditions)
        val normal = start().sleep(360).light(120).done().combatant
        assertFalse(Condition.UNCONSCIOUS in normal.conditions)
    }
}
