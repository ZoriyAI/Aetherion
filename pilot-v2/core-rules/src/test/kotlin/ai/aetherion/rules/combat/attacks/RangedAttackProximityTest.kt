package ai.aetherion.rules

import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponMastery
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

class RangedAttackProximityTest {
    private val f = RangedAttackFixture

    @Test
    fun `enemy at five feet imposes disadvantage while shooting a different target`() {
        val rolled = f.attack(f.state(), faces = intArrayOf(18, 3))
        assertEquals(3, rolled.test?.natural)
        assertFalse(requireNotNull(rolled.test).success)
    }

    @Test
    fun `enemy just outside five feet does not impose disadvantage`() {
        assertEquals(18, f.attack(f.state(5.001), faces = intArrayOf(18)).test?.natural)
        assertEquals(3, f.attack(f.state(4.999), faces = intArrayOf(18, 3)).test?.natural)
    }

    @Test
    fun `close target itself may impose disadvantage without a separate sight entry`() {
        val base = f.state(30.0)
        val state = base.replace(base.fighters.getValue(f.target).copy(point = Point3(5.0, 0.0, 0.0)))
            .copy(lines = emptyMap())
        assertEquals(3, f.attack(state, setOf(f.target), faces = intArrayOf(18, 3)).test?.natural)
    }

    @Test
    fun `nearby friendly excluded from opposition does not hinder ranged attacks`() {
        assertEquals(18, f.attack(f.state().copy(lines = emptyMap()), setOf(f.target), faces = intArrayOf(18)).test?.natural)
        assertEquals(18, f.attack(f.state().copy(lines = emptyMap()), emptySet(), faces = intArrayOf(18)).test?.natural)
    }

    @Test
    fun `null preserves melee attacks without requiring third party sight`() {
        assertEquals(18, f.attack(f.state().copy(lines = emptyMap()), null, faces = intArrayOf(18)).test?.natural)
    }

    @Test
    fun `incapacitated and equivalent conditions do not hinder ranged attacks`() {
        val conditions = listOf(Condition.INCAPACITATED, Condition.STUNNED, Condition.PARALYZED, Condition.UNCONSCIOUS, Condition.PETRIFIED)
        for (condition in conditions) {
            val state = f.condition(f.state(), f.nearby, condition).copy(lines = emptyMap())
            assertEquals(18, f.attack(state, faces = intArrayOf(18)).test?.natural, condition.name)
        }
    }

    @Test
    fun `existing advantage cancels proximity disadvantage without extra dice`() {
        val state = f.state().applyTimedMastery(f.attacker, f.target, WeaponMastery.VEX)
        val rolled = f.attack(state, faces = intArrayOf(12))
        assertEquals(12, rolled.test?.natural)
        assertFalse(requireNotNull(rolled.test).advantage)
        assertEquals(emptySet<TimedMasteryEffect>(), rolled.timedMasteries.effects)
    }

    @Test
    fun `proximity effect does not bleed into a following melee roll`() {
        val ranged = f.attack(f.state(), faces = intArrayOf(18, 3))
        assertEquals(3, ranged.test?.natural)
        assertEquals(18, f.attack(ranged, null, faces = intArrayOf(18)).test?.natural)
    }
}
