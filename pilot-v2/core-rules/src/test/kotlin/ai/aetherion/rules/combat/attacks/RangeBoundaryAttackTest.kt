package ai.aetherion.rules

import ai.aetherion.domain.Point3
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** A rounded display distance must not add a die to a player's attack. */
class RangeBoundaryAttackTest {
    @Test
    fun enemyOutsideByAVerticalOffsetDoesNotImposeDisadvantage() {
        val f = RangedAttackFixture
        val base = f.state()
        val enemy = base.fighters.getValue(f.nearby)
        val outside = base.replace(enemy.copy(point = Point3(3.0, 4.0, 1e-8)))
        assertEquals(18, f.attack(outside, faces = intArrayOf(18, 3)).test?.natural)
        val edge = base.replace(enemy.copy(point = Point3(3.0, 4.0, 0.0)))
        assertEquals(3, f.attack(edge, faces = intArrayOf(18, 3)).test?.natural)
    }
}
