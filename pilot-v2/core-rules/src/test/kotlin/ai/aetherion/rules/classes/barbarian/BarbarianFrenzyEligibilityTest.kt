package ai.aetherion.rules

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Proves that presentation and later combat facts cannot manufacture the ADR-0150 declaration right. */
internal class BarbarianFrenzyEligibilityTest {
    private val f = FrenzyFixture

    @Test
    fun `raging reckless actor without sheet eligibility receives only ordinary rage damage`() {
        val result = f.damage(f.roll(f.state(eligible = false), reckless = true), faces = intArrayOf(4))
        assertEquals(0, result.impact?.firstHitDice)
        assertEquals(9, result.impact?.rolled)
    }

    @Test
    fun `rage begun after reckless declaration cannot grant readiness`() {
        val declared = f.roll(f.state(raging = false), reckless = true, faces = intArrayOf(1, 1))
        val missed = f.damage(declared, faces = intArrayOf())
        val raging = f.rage.start(missed, f.base.hero, false)
        val result = f.damage(f.roll(raging), faces = intArrayOf(4))
        assertEquals(0, result.impact?.firstHitDice)
        assertEquals(9, result.impact?.rolled)
    }

    @Test
    fun `dexterity hit does not consume readiness for later strength hit`() {
        val dex = f.roll(f.state(), reckless = true, ability = CheckAbility.DEX, faces = intArrayOf(19))
        val first = f.damage(dex, faces = intArrayOf(4), ability = CheckAbility.DEX)
        assertEquals(0, first.impact?.firstHitDice)
        assertEquals(7, first.impact?.rolled)
        val strength = f.damage(f.roll(first))
        assertEquals(2, strength.impact?.firstHitDice)
        assertEquals(20, strength.impact?.rolled)
    }

    @Test
    fun `nonphysical strength hit does not consume readiness for later physical hit`() {
        val spell = f.roll(f.state(), reckless = true, physical = false)
        val first = f.damage(spell, faces = intArrayOf(4), physical = false)
        assertEquals(0, first.impact?.firstHitDice)
        assertEquals(7, first.impact?.rolled)
        val weapon = f.damage(f.roll(first))
        assertEquals(2, weapon.impact?.firstHitDice)
    }

    @Test
    fun `legacy declaration cannot acquire readiness when later attacks enable new policy`() {
        val old = f.roll(f.state(), reckless = true, enabled = false, faces = intArrayOf(1, 1))
        val missed = f.damage(old, faces = intArrayOf())
        val result = f.damage(f.roll(missed), faces = intArrayOf(4))
        assertEquals(0, result.impact?.firstHitDice)
        assertEquals(9, result.impact?.rolled)
    }

    @Test
    fun `deferred legacy declaration damage cannot acquire readiness`() {
        val old = f.roll(f.state(), reckless = true, enabled = false)
        val result = f.damage(old, faces = intArrayOf(4))
        assertEquals(0, result.impact?.firstHitDice)
        assertEquals(9, result.impact?.rolled)
    }

    @Test
    fun `eligible actor that declines reckless receives no rider`() {
        val result = f.damage(f.roll(f.state(), faces = intArrayOf(19)), faces = intArrayOf(4))
        assertEquals(0, result.impact?.firstHitDice)
        assertEquals(9, result.impact?.rolled)
    }
}
