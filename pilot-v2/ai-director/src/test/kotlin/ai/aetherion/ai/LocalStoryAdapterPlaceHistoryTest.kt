package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.net.InetSocketAddress

private val json = ObjectMapper()

internal class LocalSceneLanguageTest {
    @Test
    fun `scene prose stays in the selected language without changing identifiers or legacy worlds`() {
        val context = """{"sceneResidents":true,"placeMemory":true,"worldTerms":{"locale":"RU"}}"""
        val draft = schema(capture(StoryRole.ARCHITECT, context))["properties"]
        for (key in listOf("place", "opening", "need", "person", "secondPerson", "thirdNeed", "central", "side")) {
            val pattern = Regex(draft.required(key).required("pattern").asText())
            assertTrue(pattern.matches("Старый причал"))
            assertFalse(pattern.matches("Старый port"))
        }
        assertFalse(draft["opening"].has("maxLength"))
        assertEquals(40, draft["person"]["maxLength"].asInt())
        val scene = """{"current":{"kind":"FREE","words":"Hello"},"group":{"worldTerms":{"locale":"EN"}}}"""
        val gm = schema(capture(StoryRole.GM, scene))["properties"]
        for (key in listOf("reply", "development")) {
            val pattern = Regex(gm[key].required("pattern").asText())
            assertTrue(pattern.matches("The quay’s empty."))
            assertTrue(pattern.matches(""))
            assertFalse(pattern.matches("The quay пуст."))
        }
        assertFalse(gm["kind"].has("pattern"))
        val legacy = schema(capture(StoryRole.GM, """{"current":{"kind":"FREE","words":"Hi"}}"""))
        assertFalse(legacy.at("/properties/reply").has("pattern"))
    }

    @Test
    fun `plain answers and a personal refusal use the table language without constraining topic codes`() {
        val question = """{"group":{"worldTerms":{"locale":"RU"}},"current":{"kind":"QUESTION"},"memoryTopics":{"MY_AID":"Помощь"}}"""
        val request = capture(StoryRole.GM, question)
        assertEquals(listOf("ANSWER", "MY_AID"), choices(request, "kind"))
        val refusal = """{"locale":"RU","current":{"kind":"DECLINE","thread":"CENTRAL"}}"""
        for (gm in listOf(request, capture(StoryRole.GM, refusal))) {
            val letters = Regex(schema(gm).at("/properties/reply/pattern").asText())
            assertTrue(letters.matches("Житель остался у входа."))
            assertFalse(letters.matches("Житель remained у входа."))
        }
    }
}

class LocalStoryAdapterPlaceHistoryTest {
    @Test
    fun `witness prose follows the world alphabet while typed witness codes stay unchanged`() {
        val context = """{"sceneResidents":true,"placeMemory":true,"worldTerms":{"locale":"RU"}}"""
        val ru = capture(StoryRole.ARCHITECT, context)
        val en = capture(StoryRole.ARCHITECT, context.replace("RU", "EN"))
        val russian = Regex(schema(ru)["properties"]["pastAccount"]["pattern"].textValue())
        val english = Regex(schema(en)["properties"]["pastAccount"]["pattern"].textValue())
        assertTrue(russian.matches("За рекой затихла мельница."))
        assertFalse(russian.matches("За рекой затихла мельницa."))
        assertTrue(english.matches("The mill fell silent."))
        assertFalse(english.matches("The mill fell silеnt."))
        assertTrue(russian.matches("") && english.matches(""))
        assertTrue(russian.matches("Я".repeat(220)) && english.matches("I".repeat(220)))
        assertFalse(russian.matches("Я".repeat(221)) || english.matches("I".repeat(221)))
        assertFalse(russian.matches(" ") || english.matches(" "))
        assertEquals(choices(ru, "pastWitness"), choices(en, "pastWitness"))
    }

    @Test
    fun aMissingWitnessCannotBeProposedAgainForAnAbsentResident() {
        for (flag in listOf("sceneResidents", "localPassage")) {
            val request = capture(StoryRole.ARCHITECT, """{"$flag":true,"placeMemory":true,"validationError":"PAST_WITNESS"}""")
            assertEquals(listOf("OPENING", ""), choices(request, "pastWitness"))
            assertTrue("validationError=PAST_WITNESS" in instruction(request))
        }
    }

    @Test
    fun `scene and passage add required past triple only on explicit memory contract`() {
        listOf("sceneResidents", "localPassage").forEach { flag ->
            val legacy = schema(capture(StoryRole.ARCHITECT, """{"$flag":true}"""))
            val request = capture(StoryRole.ARCHITECT, """{"$flag":true,"placeMemory":true}""")
            val schema = schema(request)
            assertEquals(
                legacy["required"].map {
                    it.asText()
                } + listOf("pastWitness", "pastHours", "pastAccount"),
                schema["required"].map { it.asText() },
            )
            assertEquals(schema["required"].map { it.asText() }.toSet(), schema["properties"].fieldNames().asSequence().toSet())
            assertFalse(schema["additionalProperties"].asBoolean())
            LocalPlaceHistoryStory.PAST_FIELDS.forEach { assertEquals("string", schema["properties"][it]["type"].asText()) }
            assertEquals(listOf("OPENING", "SECOND", "THIRD", ""), choices(request, "pastWitness"))
            assertEquals((1..72).map(Int::toString) + "", choices(request, "pastHours"))
            assertEquals(220, schema["properties"]["pastAccount"]["maxLength"].asInt())
            val prompt = instruction(request)
            listOf("OPENING", "SECOND", "THIRD", "pastWitness", "pastHours", "pastAccount", "220", "72", "validationError").forEach {
                assertTrue(it in prompt, "Missing past guidance: $it")
            }
            assertTrue("все три поля — пустые строки" in prompt)
            assertTrue("Частично пустая тройка недопустима" in prompt)
            assertTrue("без их действий" in prompt && "заглушкой" in prompt)
        }
    }

    @Test
    fun `past flags do not change legacy or unrelated roles`() {
        val ordinary = capture(StoryRole.ARCHITECT, """{"placeMemory":true}""")
        assertEquals(StoryRole.ARCHITECT.fields, schema(ordinary)["required"].map { it.asText() })
        assertEquals(StoryRole.ARCHITECT.instruction(), instruction(ordinary))
        StoryRole.entries.filter { it != StoryRole.ARCHITECT }.forEach { role ->
            val baseline = capture(role, "{}")
            val flagged = capture(role, """{"placeMemory":true,"placeReturn":true,"sceneResidents":true,"localPassage":true}""")
            assertEquals(schema(baseline), schema(flagged), role.name)
            assertEquals(instruction(baseline), instruction(flagged), role.name)
        }
    }

    @Test
    fun `return supersedes other architect modes with exact contextual resident identities`() {
        val context = """{"placeReturn":true,"placeMemory":true,"sceneResidents":true,"localPassage":true,
            "place":"Площадь","opening":"Колодец у ивы","elapsedMinutes":180,"priorChange":"Починили ворот",
            "returnResidents":{"THIRD":{"person":"Лесана","need":"Сберечь воду"},"OPENING":{"person":"Бор","need":"Укрыть семена"}}}"""
        val request = capture(StoryRole.ARCHITECT, context)
        val schema = schema(request)
        assertEquals(listOf("witness", "change", "opportunity"), schema["required"].map { it.asText() })
        assertEquals(setOf("witness", "change", "opportunity"), schema["properties"].fieldNames().asSequence().toSet())
        assertEquals(listOf("THIRD", "OPENING", "NONE"), choices(request, "witness"))
        assertEquals(220, schema["properties"]["change"]["maxLength"].asInt())
        assertEquals(160, schema["properties"]["opportunity"]["maxLength"].asInt())
        assertFalse(schema["additionalProperties"].asBoolean())
        assertEquals(json.readTree(context), json.readTree(request["messages"][1]["content"].asText()))
        val prompt = instruction(request)
        listOf("place", "opening", "elapsedMinutes", "priorChange", "returnResidents", "person", "need", "NONE").forEach {
            assertTrue(it in prompt, "Missing return guidance: $it")
        }
        assertFalse("pastWitness" in prompt || "central" in prompt || "feet" in prompt)
        assertTrue("решение или действия героя" in prompt && "Не повторяй priorChange" in prompt)
    }

    @Test
    fun `return never invents an absent witness`() {
        listOf("{}", """{"SECOND":{"person":"Рута","need":"Починить навес"}}""").forEach { residents ->
            val request = capture(StoryRole.ARCHITECT, """{"placeReturn":true,"returnResidents":$residents}""")
            val expected = json.readTree(residents).fieldNames().asSequence().toList() + "NONE"
            assertEquals(expected, choices(request, "witness"))
        }
    }
}

class LocalStoryAdapterNewsTopicsTest {
    @Test
    fun `question preserves market aid and exact named news targets together`() {
        val context = """{"current":{"kind":"QUESTION","words":"Лесана, что было за три дня?"},
            "newsTopics":{"NEWS_THIRD":"Лесана","NEWS_OPENING":"Бор","NEWS_FOURTH":"Чужой","NEWS_THIRD:forged":"Чужой"},
            "memoryTopics":{"MY_AID":"Помощь","ASK_SECOND":"Рута"},
            "marketTopics":{"PRICE:weapon:club":"Дубинка","RECEIPT:weapon:club":"Дубинка"}}"""
        val request = capture(StoryRole.GM, context)
        assertEquals(
            listOf("ANSWER", "PRICE:weapon:club", "RECEIPT:weapon:club", "MY_AID", "ASK_SECOND", "NEWS_THIRD", "NEWS_OPENING"),
            choices(request, "kind"),
        )
        assertEquals(listOf(""), choices(request, "development"))
        assertEquals(json.readTree(context), json.readTree(request["messages"][1]["content"].asText()))
        val prompt = instruction(request)
        listOf("newsTopics", "current.words", "точные имена", "reply и development пусты", "4320", "три игровых дня").forEach {
            assertTrue(it in prompt, "Missing news guidance: $it")
        }
        assertTrue("Не выбирай другого адресата" in prompt && "не сочиняй" in prompt.lowercase())
    }

    @Test
    fun `clarification exists only when offered and news never reaches ordinary narration`() {
        val topic = """"newsTopics":{"NEWS_SECOND":"Рута","NEWS_CLARIFY":"Кого спросить?"}"""
        val offered = capture(StoryRole.GM, """{"current":{"kind":"QUESTION"},$topic}""")
        assertEquals(listOf("ANSWER", "NEWS_SECOND", "NEWS_CLARIFY"), choices(offered, "kind"))
        val exact = capture(StoryRole.GM, """{"current":{"kind":"QUESTION"},"newsTopics":{"NEWS_SECOND":"Рута"}}""")
        assertEquals(listOf("ANSWER", "NEWS_SECOND"), choices(exact, "kind"))
        val ordinary = capture(StoryRole.GM, """{"current":{"kind":"FREE"},$topic}""")
        assertEquals(StoryRole.GM.instruction(), instruction(ordinary))
        assertEquals(listOf("SCENE", "ANSWER", "ASK", "RULE"), choices(ordinary, "kind"))
        val legacy = capture(StoryRole.GM, """{"current":{"kind":"QUESTION"}}""")
        assertEquals(StoryRole.GM.instruction(), instruction(legacy))
        assertEquals(listOf("ANSWER"), choices(legacy, "kind"))
    }

    @Test
    fun `adapter returns actual empty model content without manufacturing place history`() {
        capture(StoryRole.ARCHITECT, """{"placeReturn":true,"returnResidents":{}}""", "")
        capture(
            StoryRole.ARCHITECT,
            """{"placeMemory":true,"sceneResidents":true}""",
            """{"pastWitness":"","pastHours":"","pastAccount":""}""",
        )
    }
}

private fun schema(request: JsonNode) = request["response_format"]["json_schema"]["schema"]
private fun instruction(request: JsonNode) = request["messages"][0]["content"].asText()
private fun choices(request: JsonNode, field: String) = schema(request)["properties"][field]["enum"].map { it.asText() }

private fun capture(role: StoryRole, context: String, content: String = "{}"): JsonNode {
    var request: JsonNode? = null
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.createContext("/v1/chat/completions") { exchange ->
        request = json.readTree(exchange.requestBody)
        val response = json.writeValueAsBytes(
            mapOf("choices" to listOf(mapOf("finish_reason" to "stop", "message" to mapOf("content" to content)))),
        )
        exchange.sendResponseHeaders(200, response.size.toLong())
        exchange.responseBody.use { it.write(response) }
    }
    server.start()
    try {
        val result = LocalStoryAdapter(port = server.address.port, model = "test-model", keyFile = null, measure = {
        }).propose(role, context)
        assertEquals(content, result)
        return requireNotNull(request)
    } finally {
        server.stop(0)
    }
}
