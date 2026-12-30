package ai.aetherion.server

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.Effect
import ai.aetherion.rules.SaveAbility
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** The shared damage boundary requires the original missed attack; no caller may invent a hit or substitute another test. */
internal class MissedAttackDamageTest : CombatFixture() {
    private val halfMiss = Effect.DealDamage(WeaponStrike(DamageType.COLD, null, 7), result = DamageBasis.MISSED_ATTACK_FOR_HALF)

    @Test
    fun absentOrSuccessfulAttackCannotAuthorizeMissDamage() {
        val before = initial()
        assertThrows(IllegalArgumentException::class.java) { before.step(halfMiss) }
        faces.add(20)
        val hit = before.step(shot)
        assertThrows(IllegalArgumentException::class.java) { hit.step(halfMiss) }
        assertEquals(30, before.victim.actor.hp.value)
        assertEquals(30, hit.victim.actor.hp.value)
        assertEquals(listOf(20), thrown)
    }

    @Test
    fun savingThrowCannotStandInForTheRequiredMissedAttack() {
        faces.add(1)
        val checked = initial().step(Effect.SavingThrow(0, ai.aetherion.domain.DifficultyClass(10), SaveAbility.DEX))
        assertThrows(IllegalArgumentException::class.java) { checked.step(halfMiss) }
        assertEquals(30, checked.victim.actor.hp.value)
        assertEquals(listOf(20), thrown)
    }

    @Test
    fun aMissedAttackIsConsumedOnceWithoutASecondDamageApplication() {
        faces.add(1)
        val missed = initial().step(shot)
        val damaged = missed.step(halfMiss)
        assertEquals(27, damaged.victim.actor.hp.value)
        assertThrows(IllegalArgumentException::class.java) { damaged.step(halfMiss) }
        assertEquals(30, missed.victim.actor.hp.value)
        assertEquals(listOf(20), thrown)
    }
}
