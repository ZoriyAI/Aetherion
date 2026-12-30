package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import ai.aetherion.domain.RollKind
import ai.aetherion.domain.TurnId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Confirms all death and rest causes use the same atomic transition rather than raw snapshot replacement. */
internal class HealthTransitionContinuityTest {
    private val owner = ActorId("health-owner")

    private fun unit(hp: Int, track: DeathTrack = DeathTrack(), temporary: Int = 0): Combatant = Combatant(
        ActorStateCodec.restore(owner, HitPoints(hp), HitPoints(10), HitPoints(temporary)),
        ArmorClass(12),
        Point3(0.0, 0.0, 0.0),
        30.0,
        track,
    )

    private fun deathSave(face: Int, success: Boolean) = HealthChange.DeathSave(
        TestResult(Trigger(owner, owner, TurnId("health-turn")), RollKind.DEATH_SAVE, face, face, 10, success),
    )

    @Test
    fun successfulNaturalTwentyRestoresOneHpAndEndsOnlyHpUnconsciousness() {
        val before = unit(0, DeathTrack(1, 2))
        val result = before.changeHealth(deathSave(20, true))
        assertEquals(1, result.actor.hp.value)
        assertEquals(DeathTrack(), result.death)
        assertFalse(Condition.UNCONSCIOUS in result.conditions)
        assertTrue(Condition.PRONE in result.conditions)
        assertEquals(DeathTrack(1, 2), before.death)
    }

    @Test
    fun zeroHpDamageAndDeathSaveFailuresUseTheSameTerminalDeathTrack() {
        val fallen = unit(0, DeathTrack(failures = 1))
        assertTrue(fallen.changeHealth(HealthChange.Damage(1, critical = true)).death.dead)
        assertTrue(fallen.changeHealth(deathSave(1, false)).death.dead)
        assertEquals(DeathTrack(failures = 2), fallen.changeHealth(HealthChange.Damage(1)).death)
        assertFalse(fallen.changeHealth(HealthChange.Damage(0, critical = true)).death.dead)
    }

    @Test
    fun anotherActorsRollOrAnOrdinaryTestCannotServeAsADeathSave() {
        val fallen = unit(0)
        val valid = deathSave(20, true).result
        val other = valid.copy(trigger = valid.trigger.copy(target = ActorId("other-owner")))
        val ordinary = valid.copy(kind = RollKind.SAVING_THROW)
        for (result in listOf(other, ordinary)) {
            assertThrows(IllegalArgumentException::class.java) { fallen.changeHealth(HealthChange.DeathSave(result)) }
        }
        assertEquals(HitPoints(0), fallen.actor.hp)
    }

    @Test
    fun stabilizationAndZeroHealingCannotReviveOrPermitAnotherDeathSave() {
        val stable = unit(0, DeathTrack(successes = 2)).changeHealth(deathSave(10, true))
        assertEquals(DeathTrack(stable = true), stable.death)
        val unchanged = stable.changeHealth(HealthChange.Heal(0))
        assertEquals(stable, unchanged)
        assertThrows(IllegalArgumentException::class.java) { stable.changeHealth(deathSave(20, true)) }
    }

    @Test
    fun longRestRecoveryReconcilesZeroHpAndExpiresTemporaryHpWithoutShrinkingAnIncrease() {
        val fallen = unit(0, DeathTrack(failures = 2), temporary = 5)
        val restored = fallen.changeHealth(HealthChange.Rest(HitPoints(8)))
        assertEquals(HitPoints(10), restored.actor.hp)
        assertEquals(HitPoints(10), restored.actor.maxHp)
        assertEquals(HitPoints(0), restored.actor.tempHp)
        assertEquals(DeathTrack(), restored.death)
        assertFalse(Condition.UNCONSCIOUS in restored.conditions)
        assertTrue(Condition.PRONE in restored.conditions)
        val increased = restored.changeHealth(HealthChange.Maximum(4)).changeHealth(HealthChange.Rest(HitPoints(10)))
        assertEquals(HitPoints(14), increased.actor.hp)
        assertEquals(HitPoints(14), increased.actor.maxHp)
    }

    @Test
    fun maximumChangesCapCurrentHpWithoutHealingWhenTheMaximumRises() {
        val wounded = unit(8)
        val raised = wounded.changeHealth(HealthChange.Maximum(4))
        assertEquals(HitPoints(8), raised.actor.hp)
        assertEquals(HitPoints(14), raised.actor.maxHp)
        val reduced = raised.changeHealth(HealthChange.Maximum(-8))
        assertEquals(HitPoints(6), reduced.actor.hp)
        assertEquals(HitPoints(6), reduced.actor.maxHp)
    }
}
