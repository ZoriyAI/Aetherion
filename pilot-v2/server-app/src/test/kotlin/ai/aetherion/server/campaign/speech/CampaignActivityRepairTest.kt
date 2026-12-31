package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.domain.StorageFailure
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignActivityRepairTest : CampaignRuntimeFixture() {
    private val replies = ArrayDeque<String>()
    private val requests = mutableListOf<JsonNode>()
    private val words = "Проверяю, откуда берётся холод."
    override val gm = StoryPort { role, context ->
        when (role) {
            StoryRole.ACTIVITY -> {
                requests.add(trialJson.readTree(context))
                replies.removeFirst()
            }
            StoryRole.GM -> """{"kind":"SCENE","reply":"Лёд тает.","development":"С карниза срываются капли."}"""
            else -> super.gm.propose(role, context)
        }
    }

    @Test
    fun aContradictoryRestCannotStartAnActivityOrLeakItsTextIntoTheRetry() {
        launch()
        val before = run()
        replies += """{"kind":"SHORT","reply":"PRIVATE_MODEL_OUTPUT"}"""
        replies += """{"kind":"NONE","reply":""}"""
        val response = say(words)
        assertEquals(2, requests.size)
        val retry = requests.last()
        assertEquals(setOf("current", "activities"), retry.fieldNames().asSequence().toSet())
        assertEquals(words, retry.path("current").asText())
        assertEquals("[]", retry.path("activities").toString())
        assertFalse("PRIVATE_MODEL_OUTPUT" in retry.toString())
        assertNull(response["activity"])
        assertEquals(before["minute"], response["minute"])
        assertEquals(before["runtime"], response["runtime"])
        assertEquals(response, run())
    }

    @Test
    fun correctionKeepsTheAcceptedClarificationButNotARejectedModelProposal() {
        launch()
        replies += """{"kind":"ASK","reply":"Какую сторону проверяете?"}"""
        say(words)
        send(CampaignVerb.CONTINUE)
        val before = run()
        replies += """{"kind":"SHORT","reply":"PRIVATE_MODEL_OUTPUT"}"""
        replies += """{"kind":"ASK","reply":"Верхний или нижний край?"}"""
        val after = say("Левую.")
        val retry = requests.last()
        assertEquals("Левую.", retry.path("current").asText())
        assertEquals(words, retry.at("/clarification/original/words").asText())
        assertEquals("Какую сторону проверяете?", retry.at("/clarification/recent/0/gm/reply").asText())
        assertFalse("PRIVATE_MODEL_OUTPUT" in retry.toString())
        assertEquals(before["pending"], after["pending"])
        assertEquals(before["minute"], after["minute"])
        assertEquals(before["runtime"], after["runtime"])
    }

    @Test
    fun correctionKeepsOnlyTheIncomingInvitationAndTheCurrentQuestion() {
        val direct = IncomingCompanion("p2", "p1", "Можно посмотреть?", false)
        val scene = mapOf("current" to words, "incomingCompanion" to direct, "people" to listOf("omit"))
        replies += """{"kind":"LONG","reply":"omit"}"""
        replies += """{"kind":"NONE","reply":""}"""
        assertEquals("NONE", gm.classifyActivity(trialJson.writeValueAsString(scene), words).kind)
        val retry = requests.last()
        assertEquals(trialJson.valueToTree<JsonNode>(direct), retry.path("incomingCompanion"))
        assertEquals(words, retry.path("current").textValue())
        assertFalse("omit" in retry.toString())
    }

    @Test
    fun extraFieldsNeverQualifyForACorrection() {
        launch()
        val before = run()
        replies += """{"kind":"SHORT","reply":"Текст","other":"ещё"}"""
        assertThrows(StorageFailure.Unavailable::class.java) { say(words) }
        assertEquals(1, requests.size)
        assertEquals(before, run())
    }

    @Test
    fun anUnclearRetryMayAskButCannotAdvanceTime() {
        launch()
        val before = run()
        replies += """{"kind":"LONG","reply":"Отдых"}"""
        replies += """{"kind":"ASK","reply":"Хотите сделать перерыв?"}"""
        val response = say(words)
        assertEquals(2, requests.size)
        assertEquals(NarrationKind.ASK, (response["answer"] as Narration).kind)
        assertNull(response["activity"])
        assertEquals(before["minute"], response["minute"])
        assertEquals(before["runtime"], response["runtime"])
    }

    @Test
    fun theOnlyCorrectionCannotSelectAnotherActivity() {
        launch()
        val before = run()
        replies += """{"kind":"LONG","reply":"Сон"}"""
        replies += """{"kind":"SHORT","reply":""}"""
        assertThrows(StorageFailure.Unavailable::class.java) { say(words) }
        assertEquals(2, requests.size)
        assertEquals(before, run())
    }
}
