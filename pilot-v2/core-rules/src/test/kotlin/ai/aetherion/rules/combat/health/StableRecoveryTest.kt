package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Natural Stable recovery exercises the same vitality and independent-condition authority as other healing. */
internal class StableRecoveryTest {
    private fun unit(hp: Int = 0, death: DeathTrack = DeathTrack(stable = true), temporary: Int = 0) = Combatant(
        ActorStateCodec.restore(ActorId("stable-owner"), HitPoints(hp), HitPoints(10), HitPoints(temporary)),
        ArmorClass(12),
        Point3(0.0, 0.0, 0.0),
        30.0,
        death,
    )

    @Test
    fun everyD4FaceSchedulesExactlyThatManyHoursWithOneRoll() {
        for (face in 1..4) {
            val sides = mutableListOf<Int>()
            val dice = DicePort {
                sides += it.value
                face
            }
            val due = StableRecovery.schedule(17L, dice)
            assertEquals(17L + face * 60L, due)
            assertEquals(listOf(4), sides)
        }
        assertEquals(60L, StableRecovery.schedule(0L, DicePort { 1 }))
    }

    @Test
    fun negativeMinuteFailsBeforeDiceAndInvalidFacesAreRejected() {
        var calls = 0
        assertThrows(IllegalArgumentException::class.java) {
            val dice = DicePort {
                calls++
                1
            }
            StableRecovery.schedule(-1L, dice)
        }
        assertEquals(0, calls)
        for (face in listOf(Int.MIN_VALUE, 0, 5, Int.MAX_VALUE)) {
            assertThrows(IllegalArgumentException::class.java) { StableRecovery.schedule(0L, DicePort { face }) }
        }
    }

    @Test
    fun scheduleRejectsOverflowAndAdmitsTheExactLastRepresentableDeadline() {
        for (face in 1..4) {
            val lastStart = Long.MAX_VALUE - face * 60L
            assertEquals(Long.MAX_VALUE, StableRecovery.schedule(lastStart, DicePort { face }))
            assertThrows(ArithmeticException::class.java) { StableRecovery.schedule(lastStart + 1L, DicePort { face }) }
        }
    }

    @Test
    fun recoveryHealsOneHpClearsDeathTrackAndEndsOnlyHpUnconsciousness() {
        val before = unit(death = DeathTrack(successes = 1, failures = 2, stable = true), temporary = 7)
        val after = StableRecovery.recover(before)
        assertEquals(HitPoints(1), after.actor.hp)
        assertEquals(HitPoints(10), after.actor.maxHp)
        assertEquals(HitPoints(7), after.actor.tempHp)
        assertEquals(DeathTrack(), after.death)
        assertFalse(after.isUnconsciousFromHp())
        assertFalse(Condition.UNCONSCIOUS in after.conditions)
        assertTrue(Condition.PRONE in after.conditions)
        assertFalse(after.unableToAct)
        assertEquals(HitPoints(0), before.actor.hp)
        assertTrue(before.death.stable)
        assertThrows(IllegalArgumentException::class.java) { StableRecovery.recover(after) }
    }

    @Test
    fun recoveryPreservesIndependentUnconsciousnessAndUnrelatedConditions() {
        val curse = ConditionInstance(Condition.UNCONSCIOUS, ActorId("curse-owner"), 1)
        val poison = ConditionInstance(Condition.POISONED, ActorId("poison-owner"), 2)
        val before = unit().applyInstance(curse).applyInstance(poison)
        val after = StableRecovery.recover(before)
        assertEquals(HitPoints(1), after.actor.hp)
        assertEquals(DeathTrack(), after.death)
        assertFalse(after.isUnconsciousFromHp())
        assertTrue(Condition.UNCONSCIOUS in after.conditions)
        assertTrue(Condition.POISONED in after.conditions)
        assertTrue(Condition.PRONE in after.conditions)
        assertEquals(setOf(curse, poison), after.recordedConditionInstances())
        assertTrue(after.unableToAct)
    }

    @Test
    fun unstableDeadAndAlreadyHealedCreaturesCannotRecover() {
        val ineligible = listOf(
            unit(death = DeathTrack()),
            unit(death = DeathTrack(failures = 2)),
            unit(death = DeathTrack(dead = true)),
            unit(hp = 1, death = DeathTrack()),
        )
        for (before in ineligible) {
            assertThrows(IllegalArgumentException::class.java) { StableRecovery.recover(before) }
        }
    }
}
