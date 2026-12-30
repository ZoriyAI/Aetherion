package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal open class FinaleFixture : PurchaseFixture() {
    protected var publicAction = true
    protected var modelCalls = 0
    override val gm = StoryPort { role, context ->
        modelCalls++
        when {
            publicAction && role == StoryRole.ACTIVITY -> trialJson.writeValueAsString(ActivityOffer("NONE", ""))
            publicAction && role == StoryRole.GM ->
                trialJson.writeValueAsString(Narration(NarrationKind.SCENE, "Она услышала.", "Причал открыт."))
            else -> super.gm.propose(role, context)
        }
    }

    protected fun vote(decision: String) = send(CampaignVerb.FINALE, mapOf("decision" to decision))

    protected fun signature(text: String) = mapOf("decision" to "SIGN", "words" to text)

    protected fun sign(text: String = "") = send(CampaignVerb.FINALE, signature(text))

    protected fun refused(input: Any) {
        val before = run()
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.FINALE, input)) }
        assertEquals(before, run())
    }
}

internal class CampaignFinaleTest : FinaleFixture() {
    @Test
    fun restartAndLostResponsesKeepEachSignatureAndAllWorldObjects() {
        assemble(4, starter = "p3")
        assertEquals(true, say("Оставлю пристань городу.")["canFinish"])
        val before = saved()
        val count = modelCalls
        vote("PROPOSE")
        val first = cmd(CampaignVerb.FINALE, signature("Вернусь весной."))
        val curtain = sign("Вернусь весной.")
        assertEquals(curtain, run(first))
        assertThrows(StorageFailure.Conflict::class.java) { run(first.copy(seat = "p4")) }
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.FINALE, signature("")).copy(seat = "p4")) }
        assertEquals(listOf("p3"), saved().finale?.signed())
        reveal("p4")
        sign()
        reveal("p1")
        sign("Иду домой.")
        reveal("p2")
        val last = cmd(CampaignVerb.FINALE, signature(""))
        val closed = sign()
        assertEquals(closed, run(last))
        assertEquals(closed, run())
        assertEquals(setOf("phase", "revision", "seat", "finale"), closed.keys)
        assertThrows(StorageFailure.Conflict::class.java) { run(first) }
        val after = saved()
        assertEquals(FinaleStage.CLOSED, after.finale?.stage)
        assertEquals(listOf("p3", "p4", "p1", "p2"), after.finale?.signed())
        assertEquals(before.base.story, after.base.story)
        assertEquals(before.minute, after.minute)
        assertTrue(CampaignObjects.changes(before, after).isEmpty())
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONTINUE) }
        assertThrows(IllegalArgumentException::class.java) { say("Начнём без остальных.") }
        assertEquals(count, modelCalls)
        assertEquals(closed, run())
    }

    @Test
    fun decliningEitherBallotNeverCarriesTheEarlierVotesForward() {
        begin()
        say("Оставлю реку свободной.")
        vote("PROPOSE")
        sign("Необязательные слова.")
        reveal("p2")
        assertNull(vote("DECLINE")["finale"])
        assertEquals("p2", saved().base.active)
        vote("PROPOSE")
        sign()
        reveal("p1")
        sign("Договорились.")
        val closed = requireNotNull(saved().finale)
        assertEquals(listOf("", "Договорились."), closed.words.map { it.text })
        vote("REOPEN")
        refused(signature("Новая судьба за других."))
        sign()
        reveal("p2")
        vote("DECLINE")
        assertEquals(closed, saved().finale)
        vote("REOPEN")
        sign()
        reveal("p1")
        assertNull(sign()["finale"])
        assertNull(saved().finale)
        assertEquals(1, saved().base.story.history.size)
        say("Я вернулся на причал.")
        assertEquals(2, saved().base.story.history.size)
    }
}

internal class CampaignFinaleGuardTest : FinaleFixture() {
    @Test
    fun soloStillNeedsExplicitConsentAndCannotSkipTheFinaleOrForceAnAnswer() {
        send(CampaignVerb.CREATE, group.copy(heroes = group.heroes.take(1)))
        send(CampaignVerb.ACCEPT)
        refused(mapOf("decision" to "PROPOSE"))
        say("Покидаю пустой причал.")
        refused(signature(""))
        vote("PROPOSE")
        assertEquals(FinaleStage.CLOSE, saved().finale?.stage)
        refused(mapOf("decision" to "SIGN"))
        refused(signature("") + ("next" to "p1"))
        refused(signature("слово\nещё"))
        refused(signature("x".repeat(201)))
        refused(signature("\uD800"))
        refused(signature("\u202Eтекст"))
        refused(mapOf("decision" to "REOPEN"))
        assertThrows(IllegalArgumentException::class.java) { send(CampaignVerb.CONTINUE) }
        sign("я".repeat(200))
        assertEquals(FinaleStage.CLOSED, saved().finale?.stage)
        refused(mapOf("decision" to "DECLINE"))
        vote("REOPEN")
        assertEquals(FinaleStage.REOPEN, saved().finale?.stage)
        assertEquals(true, sign()["canFinish"])
    }

    @Test
    fun pendingTradeAndPrivateOnlyHistoryCannotStartOrLeakIntoThePublicFinale() {
        begin()
        send(CampaignVerb.SHEET, cash())
        publicAction = false
        say("Куплю кинжал. SECRET_MARKET")
        refused(mapOf("decision" to "PROPOSE"))
        send(CampaignVerb.CONFIRM, confirmation())
        assertFalse(run().containsKey("canFinish"))
        refused(mapOf("decision" to "PROPOSE"))
        publicAction = true
        say("Хочу открыть пристань для всех.")
        val view = vote("PROPOSE")
        val json = trialJson.valueToTree<ObjectNode>(view)
        assertFalse(json.toString().contains("SECRET_MARKET"))
        val memories = json.path("finale").path("memories")
        assertEquals(1, memories.size())
        assertEquals("Причал открыт.", memories[0].path("development").textValue())
        assertEquals(1, saved().market?.purchases?.size)
        val snapshot = trialJson.valueToTree<ObjectNode>(saved().copy(finale = null))
        snapshot.remove("finale")
        assertNull(CampaignDelta.decodeCurrent(snapshot.toString()).finale)
    }
}
