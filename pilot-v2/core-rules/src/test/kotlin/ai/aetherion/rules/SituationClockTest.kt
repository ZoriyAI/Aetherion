package ai.aetherion.rules

import ai.aetherion.domain.Disclosure
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.FactKey
import ai.aetherion.domain.ProcessId
import ai.aetherion.domain.ProcessKind
import ai.aetherion.domain.ProcessMilestone
import ai.aetherion.domain.ProcessStatus
import ai.aetherion.domain.SituationEvidence
import ai.aetherion.domain.TurnId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class SituationClockTest {
    private val scope = EntityId("where")
    private val source = EntityId("source")
    private val initial = SituationClock(
        plan(6, listOf(ProcessMilestone(3, FactKey("second")), ProcessMilestone(1, FactKey("first")))),
    )

    private fun plan(limit: Int, marks: List<ProcessMilestone>, access: Disclosure = Disclosure.VISIBLE) = ProcessPlan(
        ProcessId("pressure"),
        ProcessKind.SCENE,
        scope,
        source,
        limit,
        FactKey("signal"),
        mapOf(
            FactKey("advance") to ProcessChange.Shift(3),
            FactKey("reduce") to ProcessChange.Shift(-3),
            FactKey("remove-source") to ProcessChange.Stop,
        ),
        marks,
        access,
    )

    private fun SituationClock.event(turn: String, which: String): SituationClock {
        val fact = SituationEvidence(TurnId(turn), scope, source, FactKey(which))
        return consider(fact.turn, mapOf(fact.turn to fact))
    }

    @Test
    fun `unknown cause text alone wrong scope or another source do not change pressure`() {
        val t = TurnId("event")
        val fact = SituationEvidence(t, scope, source, FactKey("advance"))
        assertSame(initial, initial.consider(t, emptyMap()))
        assertSame(initial, initial.event("1", "for drama"))
        assertSame(initial, initial.consider(t, mapOf(t to fact.copy(scope = EntityId("other")))))
        assertSame(initial, initial.consider(t, mapOf(t to fact.copy(source = EntityId("other")))))
    }

    @Test
    fun `multiple marks fire in order and stay true after a reduction and recrossing`() {
        val raised = initial.event("1", "advance")
        assertEquals(listOf("first", "second"), raised.facts.map { it.fact.raw })
        val low = raised.event("2", "reduce").event("3", "reduce")
        assertEquals(0, low.reading.value)
        val again = low.event("4", "advance")
        assertEquals(raised.facts, again.facts)
        assertEquals(0, initial.reading.value)
        assertEquals(3, raised.reading.value)
    }

    @Test
    fun `terminal outcomes are irreversible and retries cannot generate a second signal`() {
        val state = initial.event("a", "advance")
        assertSame(state, state.event("a", "advance"))
        assertThrows(IllegalArgumentException::class.java) { state.event("a", "reduce") }
        val done = state.event("b", "advance")
        assertEquals(ProcessStatus.COMPLETED, done.reading.status)
        assertEquals(1, done.facts.count { it.fact == FactKey("signal") })
        assertSame(done, done.event("c", "advance").event("d", "reduce").event("e", "remove-source"))
        val stopped = state.event("f", "remove-source")
        assertEquals(ProcessStatus.STOPPED, stopped.reading.status)
        assertEquals(state.facts, stopped.event("g", "advance").facts)
        assertSame(stopped, stopped.event("h", "advance"))
    }

    @Test
    fun `invalid limits marks changes and undiscoverable clocks are rejected`() {
        val mark = ProcessMilestone(3, FactKey("mark"))
        assertThrows(IllegalArgumentException::class.java) { plan(0, emptyList()) }
        assertThrows(IllegalArgumentException::class.java) { plan(6, listOf(mark, mark.copy(fact = FactKey("x")))) }
        assertThrows(IllegalArgumentException::class.java) { plan(6, listOf(mark.copy(at = 6))) }
        assertThrows(IllegalArgumentException::class.java) { plan(6, listOf(mark.copy(at = 0))) }
        assertThrows(IllegalArgumentException::class.java) { plan(6, emptyList(), Disclosure.HIDDEN) }
        assertThrows(IllegalArgumentException::class.java) { ProcessChange.Shift(0) }
    }

    @Test
    fun `large additions clamp without integer wraparound`() {
        val top = Int.MAX_VALUE
        val plan = ProcessPlan(
            ProcessId("large"),
            ProcessKind.LONG_TERM,
            scope,
            source,
            top,
            FactKey("done"),
            mapOf(FactKey("advance") to ProcessChange.Shift(top - 1)),
        )
        val clock = SituationClock(plan).event("1", "advance").event("2", "advance")
        assertEquals(top, clock.reading.value)
        assertEquals(1, clock.facts.size)
    }
}
