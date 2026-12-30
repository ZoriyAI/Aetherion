package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.TurnId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class TestimonyTest : SituationTrialFixture() {
    private val actors = listOf("p1", "p2", "clerk", "runner", "guild", "outside")
    private val opens = EvidenceKey("site", "bell", "repair")
    private val closes = opens.copy(fact = "flood")
    private val direct = Contact("direct", "clerk", "guild", 600, null, null)
    private val relay = Contact("letter", "clerk", "runner", 950, opens, closes)
    private val finish = Contact("report", "runner", "guild", 900, null, null)
    private val book = ContactBook(actors, listOf(direct, relay, finish))
    private val first = MessageHop("r1", "deed", "letter", "Кто-то помог.")
    private val second = MessageHop("r2", "deed", "report", "Слышал о помощи.")
    private val recipient = ActorId("guild")
    private val witness = ActorId("clerk")

    private fun withTrial(block: (SituationTrial) -> Unit) = useStore { block(SituationTrial(it, pin)) }

    private fun begin() = withTrial {
        it.create(base, draft(2), listOf(plan()), book)
        it.commit(base, seat, 0, event("deed", "repair").copy(promise = "secret"))
    }

    @Test
    fun `two reliable contacts beat a direct but weaker one without broadcasting`() {
        begin()
        withTrial {
            val scene = requireNotNull(it.read(base).linked)
            assertEquals(listOf(direct), scene.plan(TurnId("deed"), witness, recipient, ChainMode.FEWEST))
            assertEquals(listOf(relay, finish), scene.plan(TurnId("deed"), witness, recipient, ChainMode.MOST_RELIABLE))
            assertNull(scene.plan(TurnId("deed"), witness, ActorId("outside"), ChainMode.FEWEST))
            assertThrows(IllegalArgumentException::class.java) { scene.plan(TurnId("deed"), ActorId("p2"), recipient, ChainMode.FEWEST) }
            assertEquals(1L, it.read(base).version)
            assertTrue(it.read(base).journal(recipient).heard.isEmpty())
        }
    }

    @Test
    fun `only confirmed hops survive reopening and preserve private testimony`() {
        begin()
        withTrial { it.relay(base, 1, first) }
        withTrial {
            it.relay(base, 1, first)
            assertEquals(2L, it.read(base).version)
            assertTrue(it.read(base).journal(recipient).heard.isEmpty())
            it.relay(base, 2, second)
        }
        withTrial {
            val read = it.read(base)
            val view = read.journal(recipient)
            assertEquals(listOf(HeardAccount("runner", second.account)), view.heard)
            assertTrue(view.witnessed.isEmpty() && view.promises.isEmpty() && view.goals.isEmpty())
            assertFalse(trialJson.writeValueAsString(view).contains("repair"))
            assertTrue(read.recall(recipient).episodes.isEmpty())
            assertEquals(listOf(Observation("p1", "repair")), read.journal(witness).witnessed)
            assertEquals(listOf("secret"), read.journal(seat).promises)
            assertEquals(1, read.factTrail().size)
            assertEquals(3L, read.version)
        }
    }

    @Test
    fun `refusal to help leaves the bridge closed and does not rewrite the fork`() {
        val pass = CampaignId("pass")
        withTrial {
            it.create(base, draft(2), emptyList(), book)
            it.fork(base, pass, 0)
            it.commit(base, seat, 0, event("deed", "repair"))
            it.commit(pass, seat, 0, event("deed", "declined"))
            it.relay(base, 1, first)
            assertThrows(IllegalArgumentException::class.java) { it.relay(pass, 1, first) }
            assertTrue(it.read(pass).journal(ActorId("runner")).heard.isEmpty())
        }
    }

    @Test
    fun `invalid chains stale answers conflicting retries and reused turns do not mutate state`() {
        begin()
        withTrial {
            assertThrows(IllegalArgumentException::class.java) { it.relay(base, 1, second) }
            assertThrows(IllegalArgumentException::class.java) { it.relay(base, 0, first) }
            assertThrows(IllegalArgumentException::class.java) { it.relay(base, 1, first.copy(turn = "deed")) }
            it.relay(base, 1, first)
            assertThrows(IllegalArgumentException::class.java) { it.relay(base, 1, first.copy(account = "lie")) }
            assertThrows(IllegalArgumentException::class.java) { it.relay(base, 2, first.copy(turn = "r3")) }
            assertThrows(IllegalArgumentException::class.java) { it.commit(base, seat, 2, event("r1", "bypass")) }
            assertEquals(2L, it.read(base).version)
        }
    }

    @Test
    fun `closing a bridge changes the next plan without erasing earlier conversations`() {
        begin()
        withTrial {
            val other = CampaignId("other")
            it.fork(base, other, 1)
            it.relay(base, 1, first)
            it.commit(base, seat, 2, event("cut", "flood"))
            it.commit(other, seat, 1, event("cut", "flood"))
            assertThrows(IllegalArgumentException::class.java) { it.relay(other, 2, first) }
        }
        withTrial {
            val read = it.read(base)
            assertEquals(1, read.journal(ActorId("runner")).heard.size)
            assertEquals(listOf(direct), read.linked!!.plan(TurnId("deed"), witness, recipient, ChainMode.MOST_RELIABLE))
            it.relay(base, 3, second)
        }
    }

    @Test
    fun `incorrect scope and zero probability give no transmission`() {
        val disabled = book.copy(links = listOf(direct.copy(accuracyPermille = 0), relay, finish))
        val facts = setOf(opens.copy(scope = "other"), opens.copy(source = "other"))
        assertNull(disabled.path(witness, recipient, ChainMode.MOST_RELIABLE, facts))
        assertNull(disabled.path(witness, recipient, ChainMode.FEWEST, facts))
        assertThrows(IllegalArgumentException::class.java) { direct.copy(accuracyPermille = 1001) }
        assertThrows(IllegalArgumentException::class.java) { book.copy(links = listOf(direct, direct)) }
    }

    @Test
    fun `a proposed link cannot depend on a rejected root`() {
        val bad = book.copy(links = listOf(relay.copy(opens = opens.copy(fact = "required-duel"))))
        withTrial {
            assertThrows(IllegalArgumentException::class.java) { it.create(base, draft(2), emptyList(), bad) }
            it.create(base, draft(2), emptyList())
            assertThrows(IllegalArgumentException::class.java) { it.relay(base, 0, first) }
            assertEquals(0L, it.read(base).version)
        }
    }
}
