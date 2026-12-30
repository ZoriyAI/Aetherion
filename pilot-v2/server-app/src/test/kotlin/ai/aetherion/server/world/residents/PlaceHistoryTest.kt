package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal open class LocalAccountsFixture : LocalRoadFixture() {
    protected val secret = "Вчера ветер унёс синюю вывеску."
    protected val visible = "Дина заколотила окно ночлежки."
    protected val lead = "За досками видны следы сажи."
    protected var previousHours = "12"
    protected var witness = "OPENING"
    protected var account = secret
    protected val arrivals = mutableListOf<String>()
    protected var development = mapOf("witness" to "OPENING", "change" to visible, "opportunity" to lead)
    protected var drafts = 0

    override val gm = StoryPort { role, context ->
        val request = trialJson.readTree(context)
        when {
            role == StoryRole.ACCOUNT_REVIEW && request.has("witnessInquiry") -> {
                messages += context
                val game = saved()
                val selected = game.residents.questionWitness(game.base.story.world, request.required("current").textValue())
                val source = when (request.required("witnessInquiry").textValue()) {
                    "SOURCE", "CONFIRM" -> if (selected != null && topic == "NEWS_" + selected.name) "PAST" else "OTHER"
                    "DETAIL" -> "UNKNOWN"
                    else -> error("unexpected witness inquiry")
                }
                trialJson.writeValueAsString(mapOf("source" to source))
            }
            role != StoryRole.ARCHITECT -> super.gm.propose(role, context)
            request.path("placeReturn").asBoolean() -> {
                arrivals += context
                trialJson.writeValueAsString(development)
            }
            else -> {
                drafts++
                val fields = trialJson.readTree(super.gm.propose(role, context)) as ObjectNode
                fields.put("pastWitness", witness).put("pastHours", previousHours)
                    .put("pastAccount", if (request.has("localPassage")) "Ярмарка открылась в полдень." else account).toString()
            }
        }
    }

    protected fun back() {
        intent = "RETURN"
        destination = FIRST_PLACE
        say("Пойдём обратно к мосту.")
    }
}

internal class PlaceHistoryTest : LocalAccountsFixture() {
    @Test
    fun onePersonKnowsAndAnotherDoesNotEvenAfterReload() {
        fundedSolo()
        val before = saved()
        assertFalse(secret in run().toString())
        topic = "NEWS_SECOND"
        assertFalse(secret in ask("Лев, что изменилось за три дня?"))
        topic = "NEWS_OPENING"
        val answer = ask("Дина, что изменилось за три дня?")
        assertTrue(secret in answer && "Дина" in answer)
        assertTrue(answer in run()["answer"].toString())
        assertTrue(messages.none { secret in it })
        assertEquals(before.base.story, saved().base.story)
        assertEquals(before.minute, saved().minute)
        assertEquals(before.actors, saved().actors)
        assertThrows(StorageFailure.Unavailable::class.java) { ask("Лев, что изменилось?") }
        assertThrows(StorageFailure.Unavailable::class.java) { ask("Дина и Лев, что изменилось?") }
    }

    @Test
    fun anEditedWorldDoesNotInheritOrLeakTheDiscardedWitness() {
        val created = send(CampaignVerb.CREATE, group)
        assertFalse(secret in created.toString())
        account = "К ночи отворили ворота."
        send(CampaignVerb.EDIT, mapOf("premise" to "Город складов"))
        send(CampaignVerb.UNDO)
        send(CampaignVerb.ACCEPT)
        topic = "NEWS_OPENING"
        assertTrue(secret in ask("Дина, что изменилось?"))
        assertFalse(account in saved().toString())
    }

    @Test
    fun aReturnIsCausalAndHappensOnceOnlyAfterConsent() {
        fundedSolo()
        depart()
        vote()
        topic = "NEWS_OPENING"
        assertFalse(run().containsKey("firstVisitOpening"))
        val market = ask("Ива, что за новости?")
        assertFalse(secret in market)
        assertTrue("Ярмарка" in market)
        back()
        send(CampaignVerb.CANCEL)
        assertTrue(arrivals.isEmpty())
        back()
        val op = cmd(CampaignVerb.CONFIRM)
        val view = vote()
        assertEquals(view, run(op))
        assertEquals(view, run())
        val input = trialJson.readTree(arrivals.single())
        assertEquals("Ночлег", input.at("/returnResidents/OPENING/need").textValue())
        assertEquals(4L, input.path("elapsedMinutes").longValue())
        assertFalse(secret in input.toString())
        assertTrue((view["answer"] as Narration).reply.startsWith("Мост. Путь занял 2 мин."))
        assertTrue(visible in view["answer"].toString() && lead in view["answer"].toString())
        assertEquals(4L, saved().minute)
        assertTrue(visible in (view["world"] as Setting).opening)
        assertFalse(visible in saved().base.story.world.opening)
        assertEquals(saved().base.story.world.opening, view["firstVisitOpening"])
        assertFalse(secret in view["firstVisitOpening"].toString())
        assertTrue(visible in ask("Дина, что случилось?"))
        val track = requireNotNull(saved().placeHistory)
        assertEquals(track.known(FIRST_PLACE, ResidentKey.OPENING, saved().minute).map { it.key() }, track.hearings.last().reports)
        assertTrue(track.reports.last().key() in track.hearings.last().reports)
        verifyReturnedScene()
    }

    private fun verifyReturnedScene() {
        topic = "PRICE:weapon:dagger"
        val priceQuestion = "Дина, сколько стоит кинжал?"
        assertTrue(ask(priceQuestion).isNotBlank())
        val ordinary = trialJson.readTree(messages.last())
        assertEquals(priceQuestion, ordinary.at("/current/words").textValue())
        assertTrue(lead in ordinary.path("localChange").toString())
        assertFalse(secret in ordinary.toString())
    }
}
