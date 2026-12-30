package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.Disclosure
import ai.aetherion.domain.FactKey
import ai.aetherion.domain.ProcessStatus
import ai.aetherion.domain.StorageFailure
import ai.aetherion.observer.ProcessView
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class SituationTrialTest : SituationTrialFixture() {
    @Test
    fun `same accepted draft supports a free method an audible approach and an intact original after reopening`() {
        val quiet = CampaignId("quiet")
        val loud = CampaignId("loud")
        useStore { db ->
            val session = SituationTrial(db, pin)
            session.create(base, draft(3), listOf(plan()))
            session.fork(base, quiet, 0)
            session.fork(base, loud, 0)
            val offer = event("a", "copies-compared").copy(promise = "Верну копию к утру")
            session.commit(quiet, seat, 0, offer)
            session.commit(loud, seat, 0, event("b", "audible").copy(words = "Выламываю засов", witnesses = setOf("guard")))
        }
        useStore { db ->
            val session = SituationTrial(db, pin)
            val first = session.read(quiet)
            val second = session.read(loud)
            assertEquals(setOf("required-duel"), first.draft.rejected)
            assertEquals(0, first.reading().value)
            assertEquals(2, second.reading().value)
            assertEquals(listOf("Верну копию к утру"), first.commitments(ActorId("p1")))
            assertEquals(emptyList<String>(), second.commitments(ActorId("p1")))
            assertEquals(emptyList<FactKey>(), first.witnessedBy(ActorId("guard")))
            assertEquals(listOf(FactKey("audible")), second.witnessedBy(ActorId("guard")))
            assertEquals(0L, session.read(base).version)
        }
    }

    @Test
    fun `retry after reopen does not repeat milestones and a stale change or foreign choice fails`() {
        val event = event("one", "audible")
        useStore { db ->
            val session = SituationTrial(db, pin)
            session.create(base, draft(2), listOf(plan()))
            session.commit(base, seat, 0, event)
        }
        useStore { db ->
            val session = SituationTrial(db, pin)
            session.commit(base, seat, 0, event)
            assertThrows(IllegalArgumentException::class.java) { session.commit(base, seat, 0, event.copy(actor = "p2")) }
            assertThrows(IllegalArgumentException::class.java) { session.commit(base, seat, 0, event.copy(turn = "two")) }
            assertThrows(IllegalArgumentException::class.java) { session.commit(base, seat, 1, event.copy(turn = "two", actor = "p3")) }
            assertThrows(IllegalArgumentException::class.java) { session.commit(base, seat, 1, event("two", "required-duel")) }
            assertEquals(1L, session.read(base).version)
            assertEquals(1, session.read(base).effects().size)
            assertThrows(StorageFailure.Conflict::class.java) { session.create(base, draft(2), emptyList()) }
        }
    }

    @Test
    fun `a private clue only reveals the matching process to its witness`() = useStore { db ->
        val session = SituationTrial(db, pin)
        val secret = plan().copy(visibility = Disclosure.HIDDEN)
        session.create(base, draft(4), listOf(secret))
        session.commit(base, seat, 0, event("one", "mechanism-found").copy(source = "other"))
        assertNull(session.read(base).view(process, ActorId("p1")))
        session.commit(base, seat, 1, event("two", "mechanism-found"))
        val state = session.read(base)
        assertNull(state.view(process, null))
        assertNull(state.view(process, ActorId("clerk")))
        assertNull(state.view(process, ActorId("p2")))
        assertEquals(0, (state.view(process, ActorId("p1")) as ProcessView.Known).reading.value)
        val partial = CampaignId("partial")
        session.create(partial, draft(1), listOf(plan().copy(visibility = Disclosure.SIGN_ONLY)))
        assertEquals(ProcessView.Sign, session.read(partial).view(process, null))
    }

    @Test
    fun `stopped source is never restored by later noise or reloading`() {
        useStore { db ->
            val session = SituationTrial(db, pin)
            session.create(base, draft(2), listOf(plan()))
            listOf("audible", "false-alarm-verified", "audible", "source-disabled", "audible").forEachIndexed { i, key ->
                session.commit(base, seat, i.toLong(), event("t$i", key))
            }
        }
        useStore { db ->
            val state = SituationTrial(db, pin).read(base)
            assertEquals(ProcessStatus.STOPPED, state.reading().status)
            assertEquals(2, state.reading().value)
            assertEquals(listOf("listening"), state.effects().map { it.fact.raw })
        }
    }
}
