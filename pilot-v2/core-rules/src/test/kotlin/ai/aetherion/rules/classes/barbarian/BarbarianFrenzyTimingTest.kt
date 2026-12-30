package ai.aetherion.rules

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Covers own-turn readiness independently of Reckless Attack's longer advantage duration. */
internal class BarbarianFrenzyTimingTest {
    private val f = FrenzyFixture

    @Test
    fun `next own turn requires another declaration even when prior readiness was unused`() {
        val first = f.damage(f.roll(f.state(), reckless = true, faces = intArrayOf(1, 1)), faces = intArrayOf())
        val next = f.base.start(f.base.start(first, f.base.enemy), f.base.hero)
        val result = f.damage(f.roll(next, faces = intArrayOf(19)), faces = intArrayOf(4))
        assertEquals(0, result.impact?.firstHitDice)
        assertEquals(9, result.impact?.rolled)
    }

    @Test
    fun `new declaration on next own turn grants fresh two d6 after prior use`() {
        val first = f.damage(f.roll(f.state(), reckless = true))
        val next = f.base.start(f.base.start(first, f.base.enemy), f.base.hero)
        val second = f.damage(f.roll(next, reckless = true))
        assertEquals(2, first.impact?.firstHitDice)
        assertEquals(2, second.impact?.firstHitDice)
        assertEquals(20, second.impact?.rolled)
    }

    @Test
    fun `turn ending forfeits unused readiness despite reckless advantage on another turn`() {
        val miss = f.damage(f.roll(f.state(), reckless = true, faces = intArrayOf(1, 1)), faces = intArrayOf())
        val otherTurn = f.base.start(miss, f.base.enemy)
        val result = f.damage(f.roll(otherTurn), faces = intArrayOf(4))
        assertEquals(0, result.impact?.firstHitDice)
        assertEquals(9, result.impact?.rolled)
    }

    @Test
    fun `ending rage before hit removes damage eligibility`() {
        val declared = f.roll(f.state(), reckless = true, faces = intArrayOf(1, 1))
        val missed = f.damage(declared, faces = intArrayOf())
        val ended = f.rage.end(missed, f.base.hero)
        val result = f.damage(f.roll(ended), faces = intArrayOf(4))
        assertEquals(0, result.impact?.firstHitDice)
        assertEquals(7, result.impact?.rolled)
    }
}
