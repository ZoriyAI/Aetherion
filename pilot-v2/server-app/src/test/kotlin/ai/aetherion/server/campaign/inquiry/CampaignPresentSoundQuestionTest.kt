package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal abstract class PresentSoundQuestionFixture : LocalAccountsFixture() {
    protected val opening = "Под мостом тихо звенят натянутые тросы."
    protected val presentQuestion = "Дина, что за звук сейчас слышен под мостом?"
    protected var source = """{"source":"PRESENT"}"""
    protected var detail = """{"source":"OPENING"}"""
    protected var confirmation = """{"source":"PAST"}"""
    protected val ordinary = SceneOffer("ANSWER", "Над мостом светло.", "")
    protected val requests = mutableListOf<Pair<StoryRole, JsonNode>>()

    override val gm = StoryPort { role, context ->
        val data = trialJson.readTree(context)
        when {
            role == StoryRole.ARCHITECT -> {
                val raw = super.gm.propose(role, context)
                if (data.path("placeReturn").asBoolean()) {
                    raw
                } else {
                    (trialJson.readTree(raw) as ObjectNode).put("opening", opening).toString()
                }
            }
            role == StoryRole.ACCOUNT_REVIEW && data.has("witnessInquiry") -> {
                requests.add(role to data)
                when (data.required("witnessInquiry").textValue()) {
                    "SOURCE" -> source
                    "DETAIL" -> detail
                    "CONFIRM" -> confirmation
                    else -> error("unexpected witness inquiry")
                }
            }
            role == StoryRole.GM -> {
                requests.add(role to data)
                trialJson.writeValueAsString(ordinary)
            }
            else -> super.gm.propose(role, context)
        }
    }

    protected fun questionCommand(words: String) = cmd(
        CampaignVerb.SPEAK,
        mapOf("confirmed" to false, "line" to HeroLine(who, MoveKind.QUESTION, null, words)),
    )

    protected fun inquiry(mode: String, words: String, fields: Map<String, String> = emptyMap()): JsonNode =
        trialJson.valueToTree(mapOf("witnessInquiry" to mode, "current" to words) + fields)

    protected fun assertInquiries(words: String, second: String, fields: Map<String, String> = emptyMap()) {
        assertEquals(listOf(StoryRole.ACCOUNT_REVIEW, StoryRole.ACCOUNT_REVIEW), requests.map { it.first })
        assertEquals(inquiry("SOURCE", words), requests.first().second)
        assertEquals(inquiry(second, words, fields), requests.last().second)
        assertNoTestimony()
    }

    protected fun invalidAnswers(stage: String): List<String> {
        val valid = if (stage == "DETAIL") "OPENING" else "OTHER"
        val wrongStage = when (stage) {
            "SOURCE" -> "CHANGE"
            "DETAIL" -> "PAST"
            else -> "PRESENT"
        }
        return listOf(
            """{"source":"INVENTED"}""",
            """{"source":"$valid","extra":"x"}""",
            """{"source":"$wrongStage"}""",
            "{}",
            """{"source":true}""",
        )
    }

    protected fun assertNoTestimony() {
        assertTrue(requests.none { secret in it.second.toString() || account in it.second.toString() })
    }

    protected fun assertReadOnly(before: CampaignSessionV2) {
        assertEquals(before.placeHistory, saved().placeHistory)
        assertEquals(before.base.story, saved().base.story)
        assertEquals(before.minute, saved().minute)
        assertEquals(before.actors, saved().actors)
    }

    protected fun assertReplay(command: CampaignCommand, view: Map<String, Any?>) {
        val accepted = saved()
        val calls = requests.toList()
        assertEquals(view, run(command))
        assertEquals(view, run())
        assertEquals(accepted, saved())
        assertEquals(calls, requests)
    }
}

internal class CampaignPresentSoundQuestionTest : PresentSoundQuestionFixture() {
    @Test
    fun presentSoundUsesOnlyTheVerbatimPublicOpeningWithoutAFreeGmOrAHearing() {
        fundedSolo()
        val before = saved()
        assertTrue(before.base.story.history.isEmpty())
        val command = questionCommand(presentQuestion)
        val view = run(command).also { revision++ }
        assertEquals(Narration(NarrationKind.ANSWER, opening, ""), view["answer"])
        assertReadOnly(before)
        assertInquiries(presentQuestion, "DETAIL", mapOf("opening" to opening))
        assertReplay(command, view)
    }

    @Test
    fun aDirectNewsQuestionRequiresTwoIndependentReadingsAndRecordsOneExactHearing() {
        fundedSolo()
        source = """{"source":"PAST"}"""
        val before = saved()
        val track = requireNotNull(before.placeHistory)
        assertTrue(before.base.story.history.isEmpty())
        assertTrue(track.reports.any { it.account == secret })
        val words = "Дина, что изменилось за последние три дня?"
        val command = questionCommand(words)
        val view = run(command).also { revision++ }
        assertTrue(secret in (view["answer"] as Narration).reply)
        val hearing = Hearing(
            command.operation,
            command.expected + 1,
            ResidentKey.OPENING,
            FIRST_PLACE,
            track.known(FIRST_PLACE, ResidentKey.OPENING, before.minute).map { it.key() },
        )
        assertEquals(track.hearings + hearing, requireNotNull(saved().placeHistory).hearings)
        assertEquals(track.reports, requireNotNull(saved().placeHistory).reports)
        assertEquals(before.base.story, saved().base.story)
        assertEquals(before.minute, saved().minute)
        assertEquals(before.actors, saved().actors)
        assertInquiries(words, "CONFIRM")
        assertReplay(command, view)
    }

    @Test
    fun aSourceDisagreementOrAnUnknownPresentDetailAsksWithoutInventingFacts() {
        fundedSolo()
        for (past in listOf(false, true)) {
            source = if (past) """{"source":"PAST"}""" else """{"source":"PRESENT"}"""
            confirmation = """{"source":"OTHER"}"""
            detail = """{"source":"UNKNOWN"}"""
            requests.clear()
            val before = saved()
            val command = questionCommand(presentQuestion)
            val view = run(command).also { revision++ }
            val answer = view["answer"] as Narration
            assertEquals(NarrationKind.ANSWER, answer.kind)
            assertEquals("", answer.development)
            assertTrue(answer.reply.isNotBlank())
            assertFalse(secret in answer.reply || opening in answer.reply)
            assertReadOnly(before)
            assertInquiries(presentQuestion, if (past) "CONFIRM" else "DETAIL", if (past) emptyMap() else mapOf("opening" to opening))
            assertReplay(command, view)
        }
    }
}

internal class CampaignObservationBoundaryTest : PresentSoundQuestionFixture() {
    @Test
    fun anotherTopicReachesTheOrdinaryGmWithoutOfferingPrivateNews() {
        fundedSolo()
        source = """{"source":"OTHER"}"""
        val before = saved()
        val words = "Дина, что означает этот знак?"
        val command = questionCommand(words)
        val view = run(command).also { revision++ }
        assertEquals(Narration(NarrationKind.ANSWER, ordinary.reply, ""), view["answer"])
        assertReadOnly(before)
        assertEquals(listOf(StoryRole.ACCOUNT_REVIEW, StoryRole.GM), requests.map { it.first })
        assertEquals(inquiry("SOURCE", words), requests.first().second)
        val context = requests.last().second
        assertEquals(words, context.at("/current/words").textValue())
        assertEquals(opening, context.at("/world/opening").textValue())
        assertTrue(context.has("people") && context.has("continuity"))
        assertFalse(context.has("newsTopics"))
        assertNoTestimony()
        assertReplay(command, view)
    }

    @Test
    fun aReturnChangeIsSelectedVerbatimAndNeverReplacesTheOriginalOpening() {
        fundedSolo()
        depart()
        vote()
        back()
        vote()
        requests.clear()
        detail = """{"source":"CHANGE"}"""
        val before = saved()
        val words = "Дина, что сейчас видно у окна ночлежки?"
        val command = questionCommand(words)
        val view = run(command).also { revision++ }
        assertEquals(Narration(NarrationKind.ANSWER, visible, ""), view["answer"])
        assertEquals(opening, saved().base.story.world.opening)
        assertReadOnly(before)
        assertInquiries(words, "DETAIL", mapOf("opening" to opening, "change" to visible))
        assertReplay(command, view)
    }

    @Test
    fun invalidSourcesAndExtraFieldsAtEveryStageCannotWriteAnything() {
        fundedSolo()
        val before = saved()
        val command = questionCommand(presentQuestion)
        for (stage in listOf("SOURCE", "DETAIL", "CONFIRM")) {
            for (invalid in invalidAnswers(stage)) {
                setInvalidAnswer(stage, invalid)
                requests.clear()
                assertThrows(StorageFailure.Unavailable::class.java) { run(command) }
                assertEquals(before, saved())
                assertEquals(if (stage == "SOURCE") 1 else 2, requests.size)
                assertTrue(requests.all { it.first == StoryRole.ACCOUNT_REVIEW })
                assertNoTestimony()
            }
        }
    }

    private fun setInvalidAnswer(stage: String, invalid: String) {
        source = if (stage == "CONFIRM") """{"source":"PAST"}""" else """{"source":"PRESENT"}"""
        detail = """{"source":"OPENING"}"""
        confirmation = """{"source":"PAST"}"""
        when (stage) {
            "SOURCE" -> source = invalid
            "DETAIL" -> detail = invalid
            else -> confirmation = invalid
        }
    }
}
