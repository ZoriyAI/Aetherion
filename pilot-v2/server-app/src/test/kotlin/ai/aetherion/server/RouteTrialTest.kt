package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.DamageType
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.ReviewedBlueprints
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class RouteTrialTest : SituationTrialFixture() {
    private val dice = ArrayDeque<Int>()
    private val used = mutableListOf<Int>()
    private val walker = Marcher("runner", Cell(1, 0, 0), 20, 20, 0, 14, 30, true, emptySet(), "held", 2)
    private val guard = walker.copy(key = "watch", cell = Cell(0, 0, 0), concentration = null)
    private val blade = BoundaryAttack("watch", 5, Cover.NONE, false, false, false, 4, 1, 6, DamageType.SLASHING, 2)
    private val leg = RouteCell(Cell(2, 0, 0), false, listOf(blade))
    private val route = RouteRecord("runner", "now", TravelKind.WALK, null, false, listOf(walker, guard), listOf(leg))
    private val defender = ActorId("watch")
    private val mover = ActorId("runner")
    private val reaction = Resource(Pool.REACTION)

    private fun reopen(block: (RouteTrial) -> Unit) = useStore { db ->
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val live = DicePort {
                used.add(it.value)
                dice.removeFirst()
            }
            block(RouteTrial(db, pin, { CombatEngine(catalog, ReviewedBlueprints { null }, it) }, live))
        }
    }

    @Test
    fun resumeBeforeAttackAndSaveThenReadWithoutReroll() {
        reopen { assertEquals(defender, it.start(base, route).progress.waitingFor) }
        reopen { session ->
            val before = session.read(base).progress
            assertEquals(walker.cell.point(), before.state.fighters.getValue(mover).point)
            assertEquals(30.0, before.state.fighters.getValue(mover).movementLeft)
            assertThrows(IllegalArgumentException::class.java) { session.decide(base, 0, mover, RouteChoice.ACCEPT) }
            assertThrows(IllegalArgumentException::class.java) { session.decide(base, 0, defender, RouteChoice.CONCENTRATION_SAVE) }
            assertTrue(used.isEmpty())
            dice.addAll(listOf(20, 2, 5))
            val hit = session.decide(base, 0, defender, RouteChoice.ACCEPT)
            assertEquals(mover, hit.progress.waitingFor)
            assertEquals(11, hit.progress.state.fighters.getValue(mover).actor.hp.value)
        }
        reopen { session ->
            assertThrows(IllegalArgumentException::class.java) { session.decide(base, 0, defender, RouteChoice.ACCEPT) }
            assertEquals(mover, session.read(base).progress.waitingFor)
            dice.add(7)
            assertTrue(session.decide(base, 1, mover, RouteChoice.CONCENTRATION_SAVE).progress.completed)
        }
        reopen { session ->
            val after = session.read(base)
            val runner = after.progress.state.fighters.getValue(mover)
            assertEquals(2L, after.revision)
            assertEquals(25.0, runner.movementLeft)
            assertEquals(leg.cell.point(), runner.point)
            assertTrue(runner.actor.activeConcentrations.isEmpty())
            assertEquals(0, after.progress.state.fighters.getValue(defender).resources.getValue(reaction).left)
            assertEquals(listOf(20, 6, 6, 20), used)
        }
    }

    @Test
    fun declinedFirstThenSecondStopsMovementBeforeExit() {
        val other = guard.copy(key = "other", cell = Cell(0, -1, 0))
        val step = leg.copy(attacks = listOf(blade, blade.copy(owner = "other")))
        val start = route.copy(roster = listOf(other, walker.copy(hp = 3), guard), route = listOf(step))
        reopen { session ->
            assertEquals(defender, session.start(base, start).progress.waitingFor)
            val declined = session.decide(base, 0, defender, RouteChoice.DECLINE)
            assertEquals(ActorId("other"), declined.progress.waitingFor)
            assertTrue(used.isEmpty())
        }
        reopen { session ->
            dice.addAll(listOf(16, 3))
            session.decide(base, 1, ActorId("other"), RouteChoice.ACCEPT)
        }
        reopen { session ->
            val done = session.read(base).progress
            assertTrue(done.stopped)
            assertFalse(done.completed)
            assertNull(done.waitingFor)
            assertEquals(1, done.state.fighters.getValue(defender).resources.getValue(reaction).left)
            assertEquals(walker.cell.point(), done.state.fighters.getValue(mover).point)
            assertEquals(0, done.state.fighters.getValue(mover).actor.hp.value)
            assertEquals(listOf(20, 6), used)
        }
    }

    @Test
    fun invalidRouteDoesNotCreateSaveAndDeclineDoesNotSpendAnything() = reopen { session ->
        val illegal = route.copy(route = listOf(leg, leg.copy(cell = Cell(4, 0, 0))))
        assertThrows(IllegalArgumentException::class.java) { session.start(base, illegal) }
        session.start(base, route)
        val after = session.decide(base, 0, defender, RouteChoice.DECLINE).progress
        assertTrue(after.completed)
        assertEquals(1, after.state.fighters.getValue(defender).resources.getValue(reaction).left)
        assertEquals(25.0, after.state.fighters.getValue(mover).movementLeft)
        assertTrue(used.isEmpty())
    }
}
