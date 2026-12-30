package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.DieSides
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.RestInterruption
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class RestTrialTest : SituationTrialFixture() {
    private val setup = RestSetup("p1", 3, 10, 7, listOf(8, 8, 6), 60, emptySet())
    private val spend = RestDecision.Spend(DieSides(8))
    private val noRoll = DicePort { error("Unexpected roll") }

    @Test
    fun eachDecisionSpendsExactlyOneDieAndCanStopAfterSeeingTheRoll() {
        val faces = listOf(1, 8).iterator()
        useStore { db ->
            val trial = RestTrial(db, pin, DicePort { faces.next() })
            trial.start(base, setup)
            val first = trial.choose(base, 0, seat, spend)
            assertEquals(4, first.rest.hp.value)
            assertEquals(listOf(8, 6), first.rest.available.map { it.value })
            assertThrows(IllegalArgumentException::class.java) { trial.choose(base, 0, seat, spend) }
            val second = trial.choose(base, 1, seat, spend)
            assertEquals(10, second.rest.hp.value)
            assertEquals(6, second.last?.recovered?.value)
        }
        useStore { db ->
            val trial = RestTrial(db, pin, noRoll)
            assertEquals(10, trial.read(base).rest.hp.value)
            assertThrows(IllegalArgumentException::class.java) { trial.choose(base, 2, seat, spend) }
            val closed = trial.choose(base, 2, seat, RestDecision.Finish)
            assertEquals(listOf(DieSides(6)), closed.rest.available)
            assertThrows(IllegalArgumentException::class.java) { trial.choose(base, 3, seat, RestDecision.Spend(DieSides(6))) }
        }
    }

    @Test
    fun noEarlyOrInterruptedBenefit() = useStore { db ->
        val trial = RestTrial(db, pin, noRoll)
        val invalid = listOf(setup.copy(hp = 0), setup.copy(minutes = 59), setup.copy(available = listOf(20)))
        for (bad in invalid + RestInterruption.entries.map { setup.copy(interruptions = setOf(it)) }) {
            assertThrows(IllegalArgumentException::class.java) { trial.start(base, bad) }
            assertEquals(null, db.load(base))
        }
    }

    @Test
    fun wrongOwnerOrBadFaceDoesNotSpendAndFinishMaySpendNothing() = useStore { db ->
        val trial = RestTrial(db, pin, noRoll)
        trial.start(base, setup)
        assertThrows(IllegalArgumentException::class.java) { trial.choose(base, 0, ActorId("p2"), spend) }
        assertThrows(IllegalArgumentException::class.java) { RestTrial(db, pin, DicePort { 9 }).choose(base, 0, seat, spend) }
        val closed = trial.choose(base, 0, seat, RestDecision.Finish)
        assertEquals(setup.hp, closed.rest.hp.value)
        assertEquals(setup.available, closed.rest.available.map { it.value })
    }

    @Test
    fun maximumCapsActualRecoveryAndOddConstitutionRoundsDown() = useStore { db ->
        val trial = RestTrial(db, pin, DicePort { 8 })
        trial.start(base, setup.copy(hp = 9))
        val view = trial.choose(base, 0, seat, spend)
        assertEquals(10, view.rest.hp.value)
        assertEquals(1, view.last?.recovered?.value)
        assertEquals(6, setup.completed().spend(seat, DieSides(8), DicePort { 8 }).spend.recovered.value)
    }
}
