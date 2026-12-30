package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.WeaponMastery
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class RangedAttackValidationTest {
    private val f = RangedAttackFixture

    @Test
    fun `unknown or self enemy rejected before any dice or mastery consumption`() {
        val state = f.state().applyTimedMastery(f.attacker, f.target, WeaponMastery.VEX)
        for (enemies in listOf(setOf(f.attacker), linkedSetOf(f.nearby, ActorId("missing")))) {
            assertRejected(state, enemies)
        }
    }

    @Test
    fun `unknown nearby enemy sight is rejected before dice even with another visible enemy`() {
        val base = f.state()
        val state = base.replace(base.fighters.getValue(f.target).copy(point = ai.aetherion.domain.Point3(5.0, 0.0, 0.0)))
            .copy(lines = emptyMap())
        assertRejected(state, linkedSetOf(f.target, f.nearby))
    }

    @Test
    fun `reverse third party sight does not silently substitute for observer sight`() {
        assertRejected(f.state().copy(lines = mapOf((f.attacker to f.nearby) to f.clear)), f.enemies)
    }

    @Test
    fun `distant enemy does not require irrelevant sight information`() {
        assertEquals(18, f.attack(f.state(10.0).copy(lines = emptyMap()), faces = intArrayOf(18)).test?.natural)
    }

    private fun assertRejected(state: CombatState, enemies: Set<ActorId>) {
        var calls = 0
        val snapshot = state.copy()
        val checks = CombatChecks(
            CombatRolls(
                DicePort {
                    calls += 1
                    18
                },
            ),
        )
        assertThrows(IllegalArgumentException::class.java) {
            checks.resolve(state, f.trigger, Effect.AttackRoll(0, f.clear, enemies))
        }
        assertEquals(0, calls)
        assertEquals(snapshot, state)
        assertEquals(snapshot.fighters.getValue(f.attacker).resources, state.fighters.getValue(f.attacker).resources)
        assertEquals(snapshot.timedMasteries, state.timedMasteries)
    }
}
