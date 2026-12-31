package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.net.InetSocketAddress

class LocalStoryAdapterJourneySchemaTest : LocalStoryRequestFixture() {
    @Test
    fun travelPaceBelongsToAnOfferedDirectionAndOnlyToThatDirection() {
        for (direction in listOf("WALK", "RETURN")) {
            val offered = listOf(direction, "${direction}_SLOW", "${direction}_FAST")
            val source = ObjectMapper().createObjectNode()
            source.put("current", "Can we go back more slowly?")
            val activities = source.putArray("activities")
            offered.forEach { activities.add(it) }
            activities.add("${direction}_TELEPORT")
            if (direction == "RETURN") source.putObject("paths").put("place:opening", "Vault")
            val request = capture(StoryRole.ACTIVITY, source.toString())
            assertEquals(offered + listOf("NONE", "ASK"), schema(request).at("/properties/kind/enum").map { it.asText() })
            val task = instruction(request)
            assertTrue(offered.all { it in task })
            assertTrue("темп" in task && "ASK" in task && "NONE" in task)
            assertFalse((if (direction == "WALK") "RETURN_FAST" else "WALK_FAST") in task)
            assertFalse("TELEPORT" in task)
        }
    }

    @Test
    fun `local passage has separate closed architect schema and short instruction`() {
        val request =
            capture(
                StoryRole.ARCHITECT,
                """{"localPassage":true,"sceneResidents":true,
            "premise":"Мир садов","from":"Пристань","current":"Пойдём к соседнему селению",
            "knownPlaces":["Пристань"],"formerResidents":["Ива"],"validationError":"DUPLICATE_PLACE"}""",
            )
        val fields = listOf("place", "person", "need", "opening", "secondPerson", "secondNeed", "thirdPerson", "thirdNeed", "feet")
        val schema = schema(request)
        assertEquals(fields, schema["required"].map { it.asText() })
        assertEquals(fields.toSet(), schema["properties"].fieldNames().asSequence().toSet())
        assertFalse(schema["additionalProperties"].asBoolean())
        fields.forEach { assertEquals("string", schema["properties"][it]["type"].asText()) }
        assertEquals((300..3000 step 300).map(Int::toString), schema["properties"]["feet"]["enum"].map { it.asText() })
        val instruction = instruction(request)
        listOf("premise", "from", "current", "knownPlaces", "formerResidents", "validationError").forEach {
            assertTrue(it in instruction, "Missing context guidance: $it")
        }
        assertFalse(Regex("\\b(central|side)\\b").containsMatchIn(instruction))
        assertTrue(instruction.length < StoryRole.ARCHITECT.instruction().length)
    }

    @Test
    fun `legacy architect and ensemble retain original fields without passage`() {
        val ordinary = capture(StoryRole.ARCHITECT, """{"premise":"Мир"}""")
        val ensemble = capture(StoryRole.ARCHITECT, """{"sceneResidents":true}""")
        assertEquals(StoryRole.ARCHITECT.fields, schema(ordinary)["required"].map { it.asText() })
        val expanded = StoryRole.ARCHITECT.fields + listOf("secondPerson", "secondNeed", "thirdPerson", "thirdNeed")
        assertEquals(expanded, schema(ensemble)["required"].map { it.asText() })
        assertEquals(StoryRole.ARCHITECT.instruction(), instruction(ordinary))
        assertEquals(StoryRole.ARCHITECT.instruction(expanded), instruction(ensemble))
        assertFalse(schema(ordinary)["properties"].has("feet"))
    }

    @Test
    fun `activity offers only available walk return and local aid keys`() {
        val request =
            capture(
                StoryRole.ACTIVITY,
                """{"current":"Помогу Иве",
            "activities":["WALK","RETURN","AID_OPENING","AID_SECOND","AID_THIRD","AID_FORGED","WALK_REMOTE"],
            "paths":{"place:opening":"Пристань","place:0123456789abcdef0123456789abcdef":"Сады"},
            "beneficiaries":{"AID_OPENING":{"person":"Ива","need":"Поднять корзины"}}}""",
            )
        assertEquals(
            listOf("WALK", "RETURN", "AID_OPENING", "AID_SECOND", "AID_THIRD", "NONE", "ASK"),
            schema(request)["properties"]["kind"]["enum"].map { it.asText() },
        )
        assertEquals(listOf("kind", "reply"), schema(request)["required"].map { it.asText() })
        val instruction = instruction(request)
        listOf("paths", "beneficiaries", "person", "need", "RETURN", "WALK", "AID_", "Help", "ASK").forEach {
            assertTrue(it in instruction, "Missing activity guidance: $it")
        }
        assertTrue("награ" in instruction && "скрыт" in instruction && "риск" in instruction)
    }

    @Test
    fun `new activity keys remain absent unless explicitly available`() {
        val request = capture(StoryRole.ACTIVITY, """{"current":"Отдыхаю","activities":["SHORT"]}""")
        assertEquals(listOf("SHORT", "NONE", "ASK"), schema(request)["properties"]["kind"]["enum"].map { it.asText() })
        assertEquals(StoryRole.ACTIVITY.instruction(), instruction(request))
    }

    @Test
    fun `question memory topics accept exact provided selectors alongside market topics`() {
        val request =
            capture(
                StoryRole.GM,
                """{"current":{"kind":"QUESTION"},
            "memoryTopics":{"MY_AID":"Помощь","MY_AID_AND_PURCHASES":"Помощь и покупки",
            "ASK_OPENING":"Ива","ASK_SECOND":"Рута","ASK_THIRD":"Ясень","ASK_FOURTH":"Ложь","MY_AID:forged":"Ложь"},
            "marketTopics":{"RECEIPT:weapon:club":"Дубинка","AID_SECOND":"Ложь"}}""",
            )
        assertEquals(
            listOf("ANSWER", "RECEIPT:weapon:club", "MY_AID", "MY_AID_AND_PURCHASES", "ASK_OPENING", "ASK_SECOND", "ASK_THIRD"),
            schema(request)["properties"]["kind"]["enum"].map { it.asText() },
        )
        assertEquals(listOf(""), schema(request)["properties"]["development"]["enum"].map { it.asText() })
        val instruction = instruction(request)
        listOf("memoryTopics", "MY_AID_AND_PURCHASES", "ASK_OPENING", "reply", "development", "ANSWER").forEach {
            assertTrue(it in instruction, "Missing memory guidance: $it")
        }
        assertTrue(instruction.length - StoryRole.GM.instruction().length < 1000)
    }

    @Test
    fun `memory topics cannot leak into narration or invent absent choices`() {
        val question = capture(StoryRole.GM, """{"current":{"kind":"QUESTION"},"memoryTopics":{"ASK_SECOND":"Рута"}}""")
        assertEquals(listOf("ANSWER", "ASK_SECOND"), schema(question)["properties"]["kind"]["enum"].map { it.asText() })
        val narration = capture(StoryRole.GM, """{"current":{"kind":"FREE"},"memoryTopics":{"MY_AID":"Помощь"}}""")
        assertEquals(listOf("SCENE", "ANSWER", "ASK", "RULE"), schema(narration)["properties"]["kind"]["enum"].map { it.asText() })
        assertEquals(StoryRole.GM.instruction(), instruction(narration))
        val legacy = capture(StoryRole.GM, """{"current":{"kind":"QUESTION"}}""")
        assertEquals(listOf("ANSWER"), schema(legacy)["properties"]["kind"]["enum"].map { it.asText() })
        assertEquals(StoryRole.GM.instruction(), instruction(legacy))
    }
}

class LocalStoryDecisionSchemaTest : LocalStoryRequestFixture() {
    @Test
    fun explicitThreadDecisionRequiresAPublicScene() {
        for (choice in listOf("FOLLOW", "DECLINE")) {
            val context = """{"current":{"kind":"$choice","thread":"SIDE","words":"RULE"}}"""
            val request = capture(StoryRole.GM, context)
            val fields = schema(request).path("properties")
            assertEquals(listOf("SCENE"), fields.path("kind").path("enum").map { it.asText() })
            assertTrue(instruction(request).contains("current.thread"))
            assertTrue(instruction(request).contains("priorObservations"))
            assertTrue(instruction(request).contains("изменение не обязательно"))
            assertTrue(instruction(request).contains("world.place или world.opening"))
            assertTrue(instruction(request).contains("Не вводи новые предметы"))
            assertFalse(instruction(request).contains("RULE"))
        }
    }
}

open class LocalStoryRequestFixture {
    private val json = ObjectMapper()

    protected fun schema(request: JsonNode) = request["response_format"]["json_schema"]["schema"]
    protected fun instruction(request: JsonNode) = request["messages"][0]["content"].asText()

    protected fun capture(role: StoryRole, context: String): JsonNode {
        var request: JsonNode? = null
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/v1/chat/completions") { exchange ->
            request = json.readTree(exchange.requestBody)
            val response = json.writeValueAsBytes(
                mapOf("choices" to listOf(mapOf("finish_reason" to "stop", "message" to mapOf("content" to "{}")))),
            )
            exchange.sendResponseHeaders(200, response.size.toLong())
            exchange.responseBody.use { it.write(response) }
        }
        server.start()
        try {
            LocalStoryAdapter(port = server.address.port, model = "test-model", keyFile = null, measure = {}).propose(role, context)
            return requireNotNull(request)
        } finally {
            server.stop(0)
        }
    }
}
