package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.ProcessStatus
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class SituationControlsTest : SituationTrialFixture() {
    @Test
    fun `the same pressure can conceal different promises and witnesses even with clocks disabled`() = useStore { db ->
        val session = SituationTrial(db, pin)
        val a = CampaignId("request")
        val b = CampaignId("read")
        session.create(base, draft(2), emptyList())
        session.fork(base, a, 0)
        session.fork(base, b, 0)
        session.commit(a, seat, 0, event("a", "permission").copy(promise = "Верну книгу"))
        session.commit(b, seat, 0, event("b", "copied").copy(words = "Сверяю сам", witnesses = emptySet()))
        val first = session.read(a)
        val second = session.read(b)
        assertNull(first.view(process, seat))
        assertNull(second.view(process, seat))
        assertNotEquals(first.commitments(seat), second.commitments(seat))
        assertNotEquals(first.witnessedBy(ActorId("clerk")), second.witnessedBy(ActorId("clerk")))
        assertEquals(emptyList<String>(), session.read(base).commitments(seat))
    }

    @Test
    fun `different words world and metaclass do not change the effect of a verified cause`() = useStore { db ->
        val session = SituationTrial(db, pin)
        val other = CampaignId("station")
        val first = draft(1)
        val station = first.copy(
            premise = "Audit supply transfers on an orbital station",
            heroes = listOf(first.heroes.single().copy(character = "Jax", skin = "Signal broker")),
            ideas = first.ideas.map { it.copy(wording = "Station record " + it.key) },
        )
        session.create(base, first, listOf(plan()))
        session.create(other, station, listOf(plan()))
        val event = event("one", "audible")
        session.commit(base, seat, 0, event)
        session.commit(other, seat, 0, event.copy(words = "I open the intercom", goal = "Warn the crew"))
        assertEquals(session.read(base).reading(), session.read(other).reading())
        assertEquals(session.read(base).effects(), session.read(other).effects())
    }

    @Test
    fun `crossing several milestones and retrying at capacity creates a single fact after restart`() {
        val last = event("final", "smoke-sighted")
        useStore { db ->
            val session = SituationTrial(db, pin)
            session.create(base, draft(3), listOf(plan()))
            session.commit(base, seat, 0, event("first", "smoke-sighted"))
            session.commit(base, seat, 1, last)
        }
        useStore { db ->
            val session = SituationTrial(db, pin)
            session.commit(base, seat, 1, last)
            session.commit(base, seat, 2, event("later", "false-alarm-verified"))
            val state = session.read(base)
            assertEquals(ProcessStatus.COMPLETED, state.reading().status)
            assertEquals(6, state.reading().value)
            assertEquals(listOf("listening", "checking", "alarm-given"), state.effects().map { it.fact.raw })
            assertEquals(3L, state.version)
        }
    }

    @Test
    fun `a veto cannot be smuggled into a consequence and passing the phone never transfers authorship`() = useStore { db ->
        val session = SituationTrial(db, pin)
        val bad = plan().copy(finalFact = "required-duel")
        assertThrows(IllegalArgumentException::class.java) { session.create(base, draft(2), listOf(bad)) }
        assertNull(db.load(base))
        session.create(base, draft(2), emptyList())
        val next = event("one", "shared").copy(actor = "p2")
        assertThrows(IllegalArgumentException::class.java) { session.commit(base, seat, 0, next) }
        session.commit(base, ActorId("p2"), 0, next)
        assertThrows(IllegalArgumentException::class.java) { session.fork(base, CampaignId("other"), 0) }
        assertEquals(1L, session.read(base).version)
    }
}
