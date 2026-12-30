package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.CreatureState
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.resolveConcentrationResistance
import ai.aetherion.rules.useLegendaryResistance
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

class RulesInteractionTest : CombatFixture() {
    private val focus = Effect.StartConcentration(SpellId("spell:bless"))
    private val blow = Effect.DealDamage(WeaponStrike(DamageType.BLUDGEONING, null, 5))

    private fun creature(key: String) = CreatureState(requireNotNull(catalog.findRecord(BlueprintId(key))?.facts?.monster))

    @Test
    fun vulnerabilityOnceEvenWithTwoSourcesAndOddDamage() {
        val type = DamageType.BLUDGEONING
        val body = fighter(target, modifiers = listOf(Modifier.Resistance(type), Modifier.Vulnerability(type)))
            .tweaked(creature = creature("monster:skeleton"))
        val result = initial(body).step(blow)
        assertEquals(2, result.impact!!.afterResistance)
        assertEquals(4, result.impact!!.taken)
        assertEquals(26, result.victim.actor.hp.value)
    }

    @Test
    fun failedDefenseHasNoNumericThresholdOrBonusDie() {
        val blocked = listOf(Modifier.AutoFail, Modifier.Advantage, Modifier.BonusDie(DieSides(4)))
        val base = initial(fighter(target, modifiers = blocked))
        faces.add(1)
        val result = requireNotNull(base.step(Effect.ContestedCheck(-4, 10)).test)
        assertNull(result.targetNumber)
        assertEquals(-3, result.total)
        assertTrue(result.success)
        assertEquals(listOf(20), thrown)
    }

    @Test
    fun bothFailWithoutRollingAndKeepStatusQuo() {
        val blocked = listOf(Modifier.AutoFail)
        val base = initial(fighter(target, modifiers = blocked), fighter(source, modifiers = blocked))
        val result = requireNotNull(base.step(Effect.ContestedCheck(3, 4)).test)
        assertFalse(result.success)
        assertTrue(result.automaticFailure)
        assertNull(result.targetNumber)
        assertTrue(thrown.isEmpty())
    }

    private fun wounded(spent: Int = 2): CombatState {
        val dragon = creature("monster:adult-red-dragon").copy(resistanceSpent = spent)
        return initial(fighter(target).tweaked(creature = dragon)).step(focus, self).step(blow)
    }

    @Test
    fun dragonMayChooseAfterFailureWithoutRerollingOrPayingReaction() {
        val hit = wounded()
        faces.add(3)
        val pending = engine.concentrationSave(hit, target, hit.version, 0)
        assertNotNull(pending.awaitingConcentration)
        assertFalse(pending.test!!.success)
        assertEquals(hit.victim.actor.activeConcentrations, pending.victim.actor.activeConcentrations)
        assertThrows<IllegalArgumentException> { pending.useLegendaryResistance(source, pending.version) }
        assertThrows<IllegalArgumentException> { pending.useLegendaryResistance(target, hit.version) }
        assertThrows<IllegalArgumentException> { pending.step(blow) }
        assertThrows<IllegalArgumentException> { engine.concentrationSave(pending, target, pending.version, 0) }
        val saved = pending.useLegendaryResistance(target, pending.version)
        assertTrue(saved.test!!.success)
        assertNull(saved.awaitingConcentration)
        assertEquals(pending.version + 1, saved.version)
        assertEquals(0, saved.victim.creature!!.resistanceLeft)
        assertEquals(hit.victim.resources, saved.victim.resources)
        assertEquals(hit.victim.actor.activeConcentrations, saved.victim.actor.activeConcentrations)
        assertThrows<IllegalArgumentException> { saved.useLegendaryResistance(target, saved.version) }
        assertEquals(listOf(20), thrown)
    }

    @Test
    fun noPauseOnSuccessOrIfOutOfUses() {
        faces.addAll(listOf(15, 3))
        val hit = wounded()
        val success = engine.concentrationSave(hit, target, hit.version, 0)
        assertNull(success.awaitingConcentration)
        assertEquals(1, success.victim.creature!!.resistanceLeft)
        val empty = wounded(3)
        val failed = engine.concentrationSave(empty, target, empty.version, 0)
        assertNull(failed.awaitingConcentration)
        assertTrue(failed.victim.actor.activeConcentrations.isEmpty())
        assertThrows<IllegalArgumentException> { failed.useLegendaryResistance(target, failed.version) }
    }

    @Test
    fun declineDropsOnlyThisFocusAndCannotBeReopened() {
        val hit = wounded()
        faces.add(3)
        val pending = engine.concentrationSave(hit, target, hit.version, 0)
        assertThrows<IllegalArgumentException> { pending.resolveConcentrationResistance(target, hit.version, false) }
        val declined = pending.resolveConcentrationResistance(target, pending.version, false)
        assertNull(declined.awaitingConcentration)
        assertFalse(declined.test!!.success)
        assertEquals(1, declined.victim.creature!!.resistanceLeft)
        assertTrue(declined.victim.actor.activeConcentrations.isEmpty())
        assertThrows<IllegalArgumentException> { declined.useLegendaryResistance(target, declined.version) }
        assertThrows<IllegalArgumentException> { declined.resolveConcentrationResistance(target, declined.version, false) }
        assertEquals(listOf(20), thrown)
    }
}
