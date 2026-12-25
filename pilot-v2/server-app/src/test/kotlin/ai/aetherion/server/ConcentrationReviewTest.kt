package ai.aetherion.server

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Modifier
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ConcentrationReviewTest : CombatFixture() {
    private val bless = Effect.StartConcentration(SpellId("spell:bless"))

    private fun spell(key: String) = requireNotNull(catalog.findRecord(BlueprintId("spell:$key"))?.facts?.spell)

    @Test
    fun cantripAndRitualDoNotDetermineConcentration() {
        for (key in listOf("dancing-lights", "guidance", "resistance")) {
            val facts = spell(key)
            assertEquals(0, facts.circle)
            assertTrue(facts.concentration)
        }
        assertFalse(spell("fire-bolt").concentration)
        assertTrue(spell("detect-magic").ritual)
        assertTrue(spell("detect-magic").concentration)
        assertTrue(spell("identify").ritual)
        assertFalse(spell("identify").concentration)
    }

    @Test
    fun revisedWeaponAndBarkskinFlagsComeFromTheCatalog() {
        assertTrue(spell("spiritual-weapon").concentration)
        assertFalse(spell("barkskin").concentration)
        assertFalse(spell("magic-weapon").concentration)
    }

    @Test
    fun separateDamageEventsResolveInOrderAndStopRequestingSavesAfterFailure() {
        val caster = initial().step(bless, self).step(Effect.GrantTempHp(60, true))
        val first = caster.step(damage(21))
        assertEquals(10, first.impact!!.concentrationDc!!.value)
        assertThrows(IllegalArgumentException::class.java) { first.step(damage(22)) }
        assertThrows(IllegalArgumentException::class.java) { engine.concentrationSave(first, source, first.version, 0) }
        faces.addAll(listOf(10, 10))
        val kept = engine.concentrationSave(first, target, first.version, 0)
        assertTrue(kept.test!!.success)
        val next = kept.step(damage(22))
        assertEquals(11, next.impact!!.concentrationDc!!.value)
        assertThrows(IllegalArgumentException::class.java) { engine.concentrationSave(next, target, first.version, 0) }
        val lost = engine.concentrationSave(next, target, next.version, 0)
        assertFalse(lost.test!!.success)
        assertTrue(lost.victim.actor.activeConcentrations.isEmpty())
        assertNull(lost.step(damage(1)).awaitingConcentration)
        assertEquals(listOf(20, 20), thrown)
    }

    @Test
    fun noDamageAfterImmunityDoesNotCreateASave() {
        val caster = fighter(target, modifiers = listOf(Modifier.Immune(DamageType.FIRE)))
        val hit = initial(caster).step(bless, self).step(damage(40))
        assertEquals(0, hit.impact!!.taken)
        assertNull(hit.awaitingConcentration)
        assertEquals(listOf(bless.spell), hit.victim.actor.activeConcentrations)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun physicalConditionsDoNotEndConcentrationUntilTheCasterCannotAct() {
        val held = initial().step(bless, self)
            .step(Effect.ApplyCondition(Condition.PRONE))
            .step(Effect.ApplyCondition(Condition.POISONED))
        assertEquals(listOf(bless.spell), held.victim.actor.activeConcentrations)
        val stopped = held.step(Effect.ApplyCondition(Condition.INCAPACITATED))
        assertTrue(stopped.victim.actor.activeConcentrations.isEmpty())
        assertThrows(IllegalArgumentException::class.java) { stopped.step(bless, self) }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun endingConcentrationPreservesActionResourcesAndHitPoints() {
        val held = initial().step(bless, self)
        val ended = held.step(Effect.BreakConcentration, self)
        assertTrue(ended.victim.actor.activeConcentrations.isEmpty())
        assertEquals(held.victim.resources, ended.victim.resources)
        assertEquals(held.victim.actor.hp, ended.victim.actor.hp)
        assertTrue(thrown.isEmpty())
    }
}
