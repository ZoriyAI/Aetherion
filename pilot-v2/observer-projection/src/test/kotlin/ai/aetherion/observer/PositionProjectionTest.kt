package ai.aetherion.observer

import ai.aetherion.domain.Cover
import ai.aetherion.domain.Point3
import ai.aetherion.domain.VisiblePosition
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PositionProjectionTest {
    @Test
    fun positionRequiresBothEntityAndCoordinateDisclosure() {
        val fixture = fixtureEntity()
        val visible = VisiblePosition(Point3(1.0, 2.0, 45.0), Cover.HALF)
        fun projected(actors: Set<ai.aetherion.domain.ActorId>) = ProjectionInput(
            0,
            listOf(
                ProjectionEntity(fixture.entity, reference, unknown, identified, visibleTo = actors, positions = mapOf(alice to visible)),
            ),
        )
        val both = projected(setOf(alice, bob))
        val projection = ObserverProjection()
        assertEquals(visible, projection.project(both, alice).entities.single().position)
        assertNull(projection.project(both, bob).entities.single().position)
        assertTrue(projection.project(projected(setOf(bob)), alice).entities.isEmpty())
    }
}
