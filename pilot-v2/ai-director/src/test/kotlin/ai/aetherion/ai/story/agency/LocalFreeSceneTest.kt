package ai.aetherion.ai

import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LocalFreeSceneTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()

    @Test
    fun freeSpeechIsTheLastFactWithNoLossOfWitnessesOrToolAdvice() {
        val data = """{"current":{"kind":"FREE","words":"Предлагаю соседу починить навес вместе."},
            "lastDecisions":{"p2":{"SIDE":"DECLINE"}},"recent":[{"hero":{"words":"Иду за водой"}}],
            "continuity":{"residentEncounters":[]},"localServices":[{"person":"Алия","minute":123}],
            "rulesReference":{},"toolObservation":{"tool":"MCP_RULES"}}"""
        for (correction in listOf(false, true)) {
            val scene = json.readTree(data).deepCopy<ObjectNode>()
            if (correction) scene.put("worldResponseOnly", true)
            val request = capture(StoryRole.GM, scene.toString())
            val context = json.readTree(request["messages"][1]["content"].asText())
            assertEquals(scene, context)
            assertEquals("current", context.fieldNames().asSequence().last())
            val task = instruction(request)
            for (word in listOf("current.words", "localServices", "rulesReference", "toolObservation", "RULE", "ASK")) {
                assertTrue(word in task, word)
            }
            assertEquals(correction, "без реплик и имён" in task)
            assertFalse("marketTopics" in task || "MY_HIRES" in task || "RECEIPT" in task)
        }
    }

    @Test
    fun publicHistoryExplainsChronologyAndDistinguishesIntentFromOutcomeOnlyWhenPresent() {
        for (kind in listOf("FREE", "QUESTION")) {
            val data = """{"current":{"kind":"$kind","words":"Как прежде."},"continuity":{"evidence":[]}}"""
            val scene = json.readTree(data)
            assertFalse("Большее position" in instruction(capture(StoryRole.GM, data)))
            (scene["continuity"] as ObjectNode).putArray("evidence").addObject().put("position", 4)
            (scene as ObjectNode).put("place", "Рынок")
            val request = capture(StoryRole.GM, scene.toString())
            val context = json.readTree(request["messages"][1]["content"].asText())
            assertEquals(scene, context)
            if (kind == "FREE") {
                assertEquals(listOf("continuity", "current"), context.fieldNames().asSequence().toList().takeLast(2))
            }
            val task = instruction(request)
            for (field in listOf("continuity.evidence", "Большее position", "intention", "outcome", "recent")) {
                assertTrue(field in task, field)
            }
        }
    }

    @Test
    fun aKnownAgreementAndLocalNewsRemainDifferentTopicsInTheSameQuestion() {
        val data = """{"current":{"kind":"QUESTION","words":"Что мы решили?"},
            "continuity":{"evidence":[{"position":7}]},"newsTopics":{"NEWS_OPENING":"Варя"}}"""
        val request = capture(StoryRole.GM, data)
        val task = instruction(request)
        val choices = request.at("/response_format/json_schema/schema/properties/kind/enum").map { it.asText() }
        assertEquals(listOf("ANSWER", "NEWS_OPENING"), choices)
        assertTrue(task.endsWith("Обращайся к NEWS_* лишь за местными новостями."))
        assertTrue("выбери kind ANSWER" in task)
        val context = json.readTree(request.at("/messages/1/content").asText())
        assertEquals(json.readTree(data), context)
        assertEquals(listOf("continuity", "current"), context.fieldNames().asSequence().toList().takeLast(2))
        val empty = json.readTree(data)
        (empty["continuity"] as ObjectNode).putArray("evidence")
        assertFalse("лишь за местными новостями" in instruction(capture(StoryRole.GM, empty.toString())))
    }

    @Test
    fun aRequestToRecallPublicFactsBelongsToTheGmEvenWhileLongRestIsUnavailable() {
        for (options in listOf(listOf("SHORT", "AID_OPENING", "LONG"), listOf("SHORT", "AID_OPENING"))) {
            val data = """{"current":"Прошу назвать точное место.","activities":${json.writeValueAsString(options)}}"""
            val task = instruction(capture(StoryRole.ACTIVITY, data))
            assertTrue("напомнить сведения, выбирай NONE" in task)
            assertTrue("Не задавай игроку его же вопрос" in task)
            assertTrue("AID_" in task)
        }
    }

    @Test
    fun hireAndPersonalHelpHaveOneConsistentRoutingInstruction() {
        val data = """{"current":"Предлагаю вместе помочь соседям.","activities":["SHORT","HIRE_CLARIFY","AID_SECOND"],
            "beneficiaries":{"AID_SECOND":{"person":"Ива","need":"Убрать снег"}}}"""
        val request = capture(StoryRole.ACTIVITY, data)
        val context = json.readTree(request["messages"][1]["content"].asText())
        assertEquals(json.readTree(data), context)
        assertEquals("current", context.fieldNames().asSequence().last())
        val task = instruction(request)
        assertTrue("HIRE_CLARIFY" in task && "AID_" in task && "NONE" in task)
        assertFalse("vendors" in task || "BUY_" in task || "RETURN" in task || "DUEL" in task)
        assertEquals(1, Regex("HIRE_CLARIFY").findAll(task).count())
    }

    @Test
    fun architectRetryKeepsTheWorldButRemovesNamesCopiedFromPlayerRosters() {
        val data = """{"premise":"Море","sceneResidents":true,"heroes":[{"character":"Мила","seat":"p1","basis":"FIGHTER"}],
            "editingDraft":{"group":{"heroes":[{"character":"Мила","seat":"p1"}]},"world":{"place":"Мост"}},
            "rulesReference":{"key":"water"}}"""
        val regular = capture(StoryRole.ARCHITECT, data)
        assertEquals(json.readTree(data), json.readTree(regular["messages"][1]["content"].asText()))
        val corrected = json.readTree(data).deepCopy<ObjectNode>()
            .put("validationError", "RESIDENT_IS_HERO")
        val retry = capture(StoryRole.ARCHITECT, corrected.toString())
        val context = json.readTree(retry["messages"][1]["content"].asText())
        assertFalse("Мила" in context.toString())
        assertEquals("FIGHTER", context.at("/heroes/0/basis").asText())
        assertEquals("p1", context.at("/editingDraft/group/heroes/0/seat").asText())
        assertEquals("Мост", context.at("/editingDraft/world/place").asText())
        assertEquals("water", context.at("/rulesReference/key").asText())
    }

    @Test
    fun onlyTheLocalDistrictNameConflictHidesHeroNamesForRetry() {
        val data = """{"localPassage":true,"heroNames":["Соль"],"current":"Перехожу мост","formerResidents":["Ива"]}"""
        for (reason in listOf("RESIDENT_IS_HERO", "USE_KNOWN_PATH")) {
            val input = json.readTree(data).deepCopy<ObjectNode>()
                .put("validationError", reason)
            val request = capture(StoryRole.ARCHITECT, input.toString())
            val sent = json.readTree(request["messages"][1]["content"].asText())
            assertEquals(reason != "RESIDENT_IS_HERO", sent.has("heroNames"))
            assertEquals("Ива", sent.at("/formerResidents/0").asText())
            assertEquals("Перехожу мост", sent["current"].asText())
        }
    }
}

internal class LocalWorldTermsTest : LocalStoryRequestFixture() {
    @Test
    fun worldNamesGuideOnlyTheGroupsArchitectAndNarrator() {
        val group = """{"worldTerms":{"locale":"RU","names":{"ARCANA":"Ведовство"}}}"""
        val data = """{"group":$group,"current":{"kind":"FREE","words":"Гляжу на реку"}}"""
        val architect = capture(StoryRole.ARCHITECT, group)
        val narration = capture(StoryRole.GM, data)
        for (request in listOf(architect, narration)) {
            assertTrue("worldTerms.names" in instruction(request))
            assertFalse("Ведовство" in instruction(request))
            assertTrue("Ведовство" in request["messages"][1]["content"].asText())
        }
        assertFalse("worldTerms.names" in instruction(capture(StoryRole.GM, "{}")))
    }

    @Test
    fun sceneProseIsNotForcedToEndMidWordByTheSchema() {
        val context = """{"sceneResidents":true,"placeMemory":true,"rulesReference":{}}"""
        val request = capture(StoryRole.ARCHITECT, context)
        val fields = request["response_format"]["json_schema"]["schema"]["properties"]
        for (key in listOf("opening", "central", "side", "need", "secondNeed")) {
            assertEquals("string", fields[key]["type"].asText())
            assertFalse(fields[key].has("maxLength"))
        }
        assertEquals(40, fields["person"]["maxLength"].asInt())
        assertTrue("законченное предложение" in instruction(request))
    }
}
