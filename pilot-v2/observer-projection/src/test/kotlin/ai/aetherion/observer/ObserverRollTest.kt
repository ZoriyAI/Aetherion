package ai.aetherion.observer

import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.RollKind
import ai.aetherion.domain.RollRuling
import ai.aetherion.rules.RollDifficulty
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ObserverRollTest {
    private val projection = ObserverProjection()

    @Test
    fun `public DC10 comes from roll kind including missing or inconsistent input DC`() {
        listOf(RollKind.DEATH_SAVE, RollKind.MALNUTRITION_SAVE).forEach { kind ->
            listOf(null, DifficultyClass(19)).forEach { dc ->
                val roll = ProjectionRoll(alice, RollDifficulty.resolve(kind, dc), public = true)
                val view = projection.project(ProjectionInput(0, emptyList(), listOf(roll)), bob)
                assertEquals(DifficultyClass(10), view.rolls.single().dc)
                assertEquals(DcVisibility.PUBLIC, view.rolls.single().dcVisibility)
            }
        }
    }

    @Test
    fun `all other DCs deny disclosure by default including the rolling actor`() {
        RollKind.entries.filter { it !in setOf(RollKind.DEATH_SAVE, RollKind.MALNUTRITION_SAVE) }.forEach { kind ->
            val roll = ProjectionRoll(alice, RollDifficulty.resolve(kind, DifficultyClass(23)), total = 18, public = true)
            listOf(alice, bob).forEach { actor ->
                val view = projection.project(ProjectionInput(0, emptyList(), listOf(roll)), actor)
                assertNull(view.rolls.single().dc)
                assertEquals(DcVisibility.HIDDEN, view.rolls.single().dcVisibility)
                assertEquals(18, view.rolls.single().total)
            }
        }
    }

    @Test
    fun `private rolls are invisible to other actors regardless of public DC kind`() {
        val rolls = RollKind.entries.map { ProjectionRoll(alice, RollDifficulty.resolve(it), total = 17) }
        val input = ProjectionInput(0, emptyList(), rolls)
        assertTrue(projection.project(input, bob).rolls.isEmpty())
        assertEquals(RollKind.entries.size, projection.project(input, alice).rolls.size)
    }

    @Test
    fun `explicit DC disclosure applies only to selected recipients`() {
        val roll = ProjectionRoll(
            alice,
            RollDifficulty.resolve(RollKind.ABILITY_CHECK, DifficultyClass(18)),
            public = true,
            dcVisibleTo = setOf(bob),
        )
        val input = ProjectionInput(0, emptyList(), listOf(roll))
        assertNull(projection.project(input, alice).rolls.single().dc)
        assertEquals(DifficultyClass(18), projection.project(input, bob).rolls.single().dc)
        assertEquals(DcVisibility.PRIVATE, projection.project(input, bob).rolls.single().dcVisibility)
    }

    @Test
    fun `observer projects the adjudicated threshold without recalculating it`() {
        val ruling = RollRuling(RollKind.MALNUTRITION_SAVE, DifficultyClass(14), true)
        val input = ProjectionInput(2, emptyList(), listOf(ProjectionRoll(alice, ruling, public = true)))
        assertEquals(ruling.dc, projection.project(input, bob).rolls.single().dc)
    }
}
