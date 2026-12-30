package ai.aetherion.server

import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.Effect
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class SceneDistanceTest : CombatFixture() {
    private val grid = DistanceMetric.TACTICAL_GRID_5FT
    private val diagonal = Point3(5.0, 5.0, 0.0)

    @Test
    fun `one diagonal square counts as close only in a grid scene`() {
        val foe = fighter(target).relocated(point = diagonal)
        val continuous = initial(foe).step(Effect.ApplyCondition(Condition.PARALYZED))
        faces.addAll(listOf(14, 14, 14, 14))
        assertFalse(requireNotNull(continuous.step(shot).test).critical)
        val table = continuous.copy(metric = grid)
        assertTrue(requireNotNull(table.step(shot).test).critical)
        assertEquals(DistanceMetric.EUCLIDEAN_3D, continuous.metric)
    }

    @Test
    fun `prone advantage and forced movement use the same scene metric`() {
        val prone = initial(fighter(target).relocated(point = diagonal)).step(Effect.ApplyCondition(Condition.PRONE))
        val table = prone.copy(metric = grid)
        faces.addAll(listOf(14, 4, 14, 4))
        assertEquals(4, requireNotNull(prone.step(shot).test).natural)
        assertEquals(14, requireNotNull(table.step(shot).test).natural)
        val push = Effect.ForcedMovement(zero, Feet(5))
        assertThrows(IllegalArgumentException::class.java) { prone.step(push) }
        assertEquals(zero, table.step(push).victim.point)
        assertEquals(15.0, table.step(Effect.MoveActor(zero, true)).victim.movementLeft)
    }

    @Test
    fun `translated grid accepts full cells including vertical offsets and refuses partial steps`() {
        val start = Point3(-2.5, 2.5, 7.5)
        assertEquals(10.0, grid.feet(start, Point3(-7.5, 7.5, -2.5)))
        assertEquals(5.0, grid.feet(zero, Point3(-5.0, 5.0, -5.0)))
        val partial = Point3(5.0, 4.0, 5.0)
        assertThrows(IllegalArgumentException::class.java) { initial().copy(metric = grid).step(Effect.MoveActor(partial)) }
        assertThrows(IllegalArgumentException::class.java) { initial(fighter(target).relocated(point = partial)).copy(metric = grid) }
        assertEquals(partial, initial().step(Effect.MoveActor(partial)).victim.point)
    }
}
