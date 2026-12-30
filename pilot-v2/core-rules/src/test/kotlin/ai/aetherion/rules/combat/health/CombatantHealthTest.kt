package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Exercises the vitality authority directly, including rejection before a source snapshot can change. */
internal class CombatantHealthTest {
    private val owner = ActorId("health-owner")

    private fun unit(hp: Int = 8, temporary: Int = 0, death: DeathTrack = DeathTrack()): Combatant = Combatant(
        ActorStateCodec.restore(owner, HitPoints(hp), HitPoints(10), HitPoints(temporary)),
        ArmorClass(12),
        Point3(0.0, 0.0, 0.0),
        30.0,
        death,
    )

    @Test
    fun damageAbsorbsTemporaryHpBeforeCurrentHpWithoutChangingTheSource() {
        val before = unit(temporary = 4)
        val after = before.changeHealth(HealthChange.Damage(7))
        assertEquals(HitPoints(5), after.actor.hp)
        assertEquals(HitPoints(0), after.actor.tempHp)
        assertEquals(HitPoints(8), before.actor.hp)
        assertEquals(HitPoints(4), before.actor.tempHp)
        assertEquals(after, before.changeHealth(HealthChange.Damage(7)))
    }

    @Test
    fun massiveDamageUsesTheRemainderAfterTemporaryHp() {
        val protected = unit(temporary = 5).changeHealth(HealthChange.Damage(18))
        assertEquals(0, protected.actor.hp.value)
        assertFalse(protected.death.dead)
        assertTrue(unit(temporary = 5).changeHealth(HealthChange.Damage(23)).death.dead)
    }

    @Test
    fun healingEndsOnlyHpUnconsciousnessAndRetainsProneAndIndependentSources() {
        val curse = ConditionInstance(Condition.UNCONSCIOUS, ActorId("curse-owner"), 1)
        val fallen = unit(0, death = DeathTrack(1, 2)).applyInstance(curse)
        val healed = fallen.changeHealth(HealthChange.Heal(3))
        assertEquals(HitPoints(3), healed.actor.hp)
        assertEquals(DeathTrack(), healed.death)
        assertFalse(healed.isUnconsciousFromHp())
        assertTrue(Condition.PRONE in healed.conditions)
        assertTrue(Condition.UNCONSCIOUS in healed.conditions)
        assertEquals(setOf(curse), healed.recordedConditionInstances())
        assertTrue(healed.unableToAct)
    }

    @Test
    fun reachingZeroEndsConcentrationAndHpHealingDoesNotRestoreIt() {
        val focused = unit().changeConcentration(listOf(SpellId("focus")))
        val fallen = focused.changeHealth(HealthChange.Damage(8))
        assertTrue(fallen.actor.activeConcentrations.isEmpty())
        assertTrue(fallen.isUnconsciousFromHp())
        val healed = fallen.changeHealth(HealthChange.Heal(1))
        assertFalse(healed.isUnconsciousFromHp())
        assertFalse(Condition.UNCONSCIOUS in healed.conditions)
        assertTrue(Condition.PRONE in healed.conditions)
        assertTrue(healed.actor.activeConcentrations.isEmpty())
    }

    @Test
    fun temporaryPoolsRequireAChoiceAndNeverAddOrRestoreCurrentHp() {
        val before = unit(0, temporary = 4)
        assertEquals(4, before.changeHealth(HealthChange.Temporary(9, false)).actor.tempHp.value)
        val replaced = before.changeHealth(HealthChange.Temporary(9, true))
        assertEquals(9, replaced.actor.tempHp.value)
        assertEquals(0, replaced.actor.hp.value)
        assertTrue(replaced.unableToAct)
    }

    @Test
    fun invalidChangesAndHealingTheDeadFailWithoutChangingTheSnapshot() {
        val before = unit()
        for (change in listOf(HealthChange.Heal(-1), HealthChange.Damage(-1), HealthChange.Maximum(-10))) {
            assertThrows(IllegalArgumentException::class.java) { before.changeHealth(change) }
        }
        val dead = before.changeHealth(HealthChange.Death)
        assertThrows(IllegalArgumentException::class.java) { dead.changeHealth(HealthChange.Heal(10)) }
        assertThrows(IllegalArgumentException::class.java) { dead.changeHealth(HealthChange.Temporary(10, true)) }
        assertEquals(HitPoints(8), before.actor.hp)
        assertEquals(DeathTrack(), before.death)
    }

    @Test
    fun sharedHealingCapsAfterWideAdditionAndRejectsNegativeAmounts() {
        val maximum = HitPoints(Int.MAX_VALUE)
        assertEquals(maximum, healedHp(HitPoints(Int.MAX_VALUE - 1), maximum, Int.MAX_VALUE))
        assertEquals(HitPoints(8), healedHp(HitPoints(8), HitPoints(10), 0))
        assertThrows(IllegalArgumentException::class.java) { healedHp(HitPoints(8), HitPoints(10), -1) }
        assertThrows(IllegalArgumentException::class.java) { healedHp(HitPoints(11), HitPoints(10), 1) }
    }
}
