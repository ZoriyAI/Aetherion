package ai.aetherion.server

import ai.aetherion.domain.Cover
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Impact
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.SightLine
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class CombatRulesTest : CombatFixture() {
    @Test
    fun layersAndConcentrationUseDamageBeforeTempHp() {
        val mods = listOf(Modifier.Resistance(DamageType.FIRE), Modifier.Reduction(5), Modifier.Resistance(DamageType.FIRE))
        val focus = Effect.StartConcentration(SpellId("focus"))
        val first = initial(fighter(target, modifiers = mods)).step(focus).step(Effect.GrantTempHp(12, true)).step(damage(28))
        assertEquals(Impact(28, 23, 11, 11, 11, DifficultyClass(10)), first.impact)
        assertEquals(1, first.victim.actor.tempHp.value)
        assertThrows(IllegalArgumentException::class.java) { first.step(Effect.Heal(1)) }
        assertThrows(IllegalArgumentException::class.java) { engine.concentrationSave(first, source, first.version, 0) }
        faces.add(9)
        val failed = engine.concentrationSave(first, target, first.version, 0)
        assertTrue(failed.victim.actor.activeConcentrations.isEmpty())
        val more = mods.reversed() + Modifier.Vulnerability(DamageType.FIRE)
        val second = initial(fighter(target, modifiers = more)).step(focus).step(damage(28))
        assertEquals(8, second.victim.actor.hp.value)
        assertEquals(DifficultyClass(11), second.impact?.concentrationDc)
        val capped = initial().step(focus).step(Effect.GrantTempHp(100, true)).step(damage(90))
        assertEquals(DifficultyClass(30), capped.impact?.concentrationDc)
    }

    @Test
    fun noDamageDiceUntilReactionAndNeverWhenShieldStopsHit() {
        faces.add(10)
        val attack = initial().step(shot)
        val op = Effect.OpenReactionWindow(Effect.RegisterModifier(ModifierId("shield"), Modifier.AcBonus(5)))
        val paused = attack.step(op)
        assertEquals(listOf(20), thrown)
        assertThrows(IllegalArgumentException::class.java) { paused.step(hit) }
        assertThrows(IllegalArgumentException::class.java) { engine.respond(paused, source, paused.version, true) }
        assertThrows(IllegalArgumentException::class.java) { engine.respond(paused, target, paused.version - 1, true) }
        val accepted = engine.respond(paused, target, paused.version, true)
        val result = accepted.step(hit)
        assertEquals(0, result.victim.resources.getValue(reaction).left)
        assertEquals(30, result.victim.actor.hp.value)
        assertEquals(listOf(20), thrown)
        assertThrows(IllegalArgumentException::class.java) { engine.respond(accepted, target, paused.version, true) }
        faces.add(7)
        val passed = engine.respond(paused, target, paused.version, false).step(hit)
        assertEquals(1, passed.victim.resources.getValue(reaction).left)
        assertEquals(20, passed.victim.actor.hp.value)
        assertThrows(IllegalArgumentException::class.java) { passed.step(hit) }
    }

    @Test
    fun attackNaturalFacesAndCancellation() {
        val mods = listOf(Modifier.Advantage, Modifier.Advantage, Modifier.Disadvantage)
        val state = initial(attacker = fighter(source, modifiers = mods))
        faces.addAll(listOf(1, 20, 5, 6))
        assertNull(state.step(shot.copy(bonus = 100)).step(hit).impact)
        val result = state.step(shot.copy(bonus = -100)).step(hit)
        assertEquals(14, result.impact?.taken)
        assertEquals(listOf(20, 20, 8, 8), thrown)
        assertThrows(IllegalArgumentException::class.java) { state.step(shot.copy(path = SightLine(Cover.TOTAL, false))) }
    }

    @Test
    fun savesChecksAndDeathHaveDistinctNaturalRules() {
        faces.addAll(listOf(1, 20, 1, 20, 10, 10, 10, 9, 11))
        val down = initial(fighter(target, 0))
        val first = down.step(Effect.DeathSave(50), self)
        assertEquals(2, first.victim.death.failures)
        assertFalse(first.test!!.success)
        assertEquals(1, first.step(Effect.DeathSave(-50), self).victim.actor.hp.value)
        assertTrue(initial().step(Effect.SavingThrow(25, DifficultyClass(20))).test!!.success)
        assertFalse(initial().step(Effect.AbilityCheck(0, DifficultyClass(21))).test!!.success)
        val stable = (1..3).fold(down) { state, _ -> state.step(Effect.DeathSave(0), self) }
        assertTrue(stable.victim.death.stable)
        assertEquals(0, stable.victim.actor.hp.value)
        assertEquals(3, stable.step(Effect.Heal(3)).victim.actor.hp.value)
        assertTrue(initial().step(Effect.ContestedCheck(0, 0)).test!!.success)
        assertTrue(initial().step(damage(60)).victim.death.dead)
    }

    @Test
    fun nonStackingImmunityThresholdAndHalfSave() {
        val mods = listOf(Modifier.Immune(DamageType.FIRE), Modifier.Vulnerability(DamageType.FIRE))
        assertEquals(0, initial(fighter(target, modifiers = mods)).step(damage(100)).impact?.taken)
        val threshold = listOf(Modifier.Threshold(10), Modifier.Vulnerability(DamageType.FIRE))
        faces.add(14)
        val save = initial(fighter(target, modifiers = threshold)).step(Effect.SavingThrow(1, DifficultyClass(15)))
        assertEquals(0, save.step(damage(19).copy(result = DamageBasis.SAVE_FOR_HALF)).impact?.taken)
        assertEquals(20, save.step(damage(20).copy(result = DamageBasis.SAVE_FOR_HALF)).impact?.taken)
    }
}
