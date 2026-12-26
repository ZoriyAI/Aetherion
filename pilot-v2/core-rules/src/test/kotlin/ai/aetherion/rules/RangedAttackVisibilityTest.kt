package ai.aetherion.rules

import ai.aetherion.domain.Cover
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class RangedAttackVisibilityTest {
    private val f = RangedAttackFixture

    @Test
    fun `blinded nearby enemy cannot see attacker and does not require a sight line`() {
        val state = f.condition(f.state(), f.nearby, Condition.BLINDED).copy(lines = emptyMap())
        assertEquals(18, f.attack(state, faces = intArrayOf(18)).test?.natural)
    }

    @Test
    fun `obscured or fully covered enemy sight cannot impose proximity disadvantage`() {
        for (line in listOf(SightLine(Cover.NONE, true), SightLine(Cover.TOTAL, false))) {
            val state = f.state().copy(lines = mapOf((f.nearby to f.attacker) to line))
            assertEquals(18, f.attack(state, faces = intArrayOf(18)).test?.natural)
        }
    }

    @Test
    fun `enemy invisibility does not prevent that enemy from seeing the attacker`() {
        val state = f.condition(f.state(), f.nearby, Condition.INVISIBLE)
        assertEquals(3, f.attack(state, faces = intArrayOf(18, 3)).test?.natural)
    }

    @Test
    fun `unseen attacker receives advantage and creates no proximity disadvantage`() {
        val state = f.condition(f.state(), f.attacker, Condition.INVISIBLE)
        val rolled = f.attack(state, faces = intArrayOf(3, 18))
        assertEquals(18, rolled.test?.natural)
        assertTrue(requireNotNull(rolled.test).advantage)
    }

    @Test
    fun `third enemy detecting attacker cancels advantage from being unseen by target`() {
        val invisible = f.condition(f.state(), f.attacker, Condition.INVISIBLE)
        val state = invisible.copy(lines = mapOf((f.nearby to f.attacker) to f.clear.copy(attackerDetectsInvisible = true)))
        assertEquals(12, f.attack(state, faces = intArrayOf(12)).test?.natural)
    }

    @Test
    fun `third party uses observer direction of invisibility detection`() {
        val invisible = f.condition(f.state(), f.attacker, Condition.INVISIBLE)
        val state = invisible.copy(lines = mapOf((f.nearby to f.attacker) to f.clear.copy(defenderDetectsInvisible = true)))
        assertEquals(18, f.attack(state, faces = intArrayOf(3, 18)).test?.natural)
    }

    @Test
    fun `target detecting invisible attacker supplies disadvantage in reverse direction`() {
        val invisible = f.condition(f.state(), f.attacker, Condition.INVISIBLE)
        val unit = invisible.fighters.getValue(f.target).copy(point = ai.aetherion.domain.Point3(5.0, 0.0, 0.0))
        val state = invisible.replace(unit).copy(lines = emptyMap())
        val path = f.clear.copy(defenderDetectsInvisible = true)
        assertEquals(3, f.attack(state, setOf(f.target), path, 18, 3).test?.natural)
    }

    @Test
    fun `ranged disadvantage coexists with cover and flat modifiers`() {
        val base = f.state()
        val source = base.fighters.getValue(f.attacker).copy(
            modifiers = mapOf(ai.aetherion.domain.ModifierId("flat") to Modifier.Flat(4)),
        )
        val rolled = f.attack(base.replace(source), path = SightLine(Cover.HALF, false), faces = intArrayOf(18, 3))
        assertEquals(3, rolled.test?.natural)
        assertEquals(7, rolled.test?.total)
        assertEquals(12, rolled.test?.targetNumber)
    }
}
