package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.networknt.schema.JsonSchemaFactory
import com.networknt.schema.SpecVersion
import com.sun.net.httpserver.HttpServer
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.net.InetSocketAddress

class LocalStoryAdapterWorkSchemaTest {
    private val json = ObjectMapper()
    private val context = """{"serviceAssignment":true,"place":"Порт","current":"Лира, помоги Дине",
        "workers":{"W2":{"person":"Лира","work":"Местная помощь","asset":"","remainingMinutes":30}},
        "recipients":{"SECOND":{"person":"Дина","need":"Нужна помощь"}}}"""

    @Test
    fun `assessment has exactly five required string fields and filtered keys`() {
        val request = captureWorkRequest(StoryRole.GM, context)
        val schema = schema(request)
        val fields = listOf("scope", "worker", "recipient", "minutes", "reply")
        assertEquals(fields, schema["required"].map { it.asText() })
        assertEquals(fields, schema["properties"].fieldNames().asSequence().toList())
        assertFalse(schema["additionalProperties"].asBoolean())
        assertTrue(request["response_format"]["json_schema"]["strict"].asBoolean())
        assertEquals(listOf("RISK", "OUTSIDE", "UNCLEAR", "REFUSE", "LOCAL_DUTY"), choices(request, "scope"))
        assertFalse(schema["properties"].has("kind"))
        assertEquals(listOf("", "W2"), choices(request, "worker"))
        assertEquals(listOf("", "SECOND"), choices(request, "recipient"))
        assertEquals(listOf("", "1", "10", "30"), choices(request, "minutes"))
    }

    @Test
    fun `invalid worker and resident records never authorize ready`() {
        val malformed = """{"serviceAssignment":true,"workers":{
            "W0":{"person":"Лира","work":"Помочь","asset":"","remainingMinutes":60},
            "W1":{"person":"Лира","work":"Помочь","asset":"","remainingMinutes":"60"},
            "W3":{"person":"Лира","work":"Помочь","remainingMinutes":60},
            "W4":{"person":"Лира","work":"Помочь","asset":"","remainingMinutes":0},
            "W5":{"person":"Лира","work":"Помочь","asset":"","remainingMinutes":1.5},
            "W6":{"person":" ","work":"Помочь","asset":"","remainingMinutes":60},
            "W7":{"person":"Лира","work":"Помочь","asset":"","remainingMinutes":60,"price":2}},
            "recipients":{"OPENING":{"person":"Дина","need":""},"AID_SECOND":{"person":"Дина","need":"Помочь"},
            "THIRD":{"person":"Дина","need":"Помочь","private":"secret"}}}"""
        val request = captureWorkRequest(StoryRole.GM, malformed)
        assertEquals(listOf("RISK", "OUTSIDE", "UNCLEAR", "REFUSE"), choices(request, "scope"))
        for (field in listOf("worker", "recipient", "minutes")) assertEquals(listOf(""), choices(request, field))
    }

    @Test
    fun `assignment does not inherit architect history influence or question fields`() {
        val mixed = context.dropLast(1) + """, "serviceInquiry":true,"placeReturn":true,"placeMemory":true,
            "localPassage":true,"sceneResidents":true,"influence":{},"current":{"kind":"QUESTION"}}"""
        assertEquals(
            listOf("scope", "worker", "recipient", "minutes", "reply"),
            schema(captureWorkRequest(StoryRole.GM, mixed))["required"].map {
                it.asText()
            },
        )
        for (role in StoryRole.entries.filter { it != StoryRole.GM }) {
            val ordinary = schema(captureWorkRequest(role, "{}"))["required"]
            assertEquals(ordinary, schema(captureWorkRequest(role, """{"serviceAssignment":true}"""))["required"])
        }
        assertEquals(
            listOf("kind", "reply", "development"),
            schema(captureWorkRequest(StoryRole.GM, """{"serviceAssignment":false}"""))["required"].map {
                it.asText()
            },
        )
    }

    @Test
    fun `assessment rejects foreign keys hidden fields missing fields and invalid strings`() {
        val schema = schema(captureWorkRequest(StoryRole.GM, context))
        val validator = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012).getSchema(schema.toString().byteInputStream())
        val base = mapOf(
            "scope" to "LOCAL_DUTY",
            "worker" to "W2",
            "recipient" to "SECOND",
            "minutes" to "10",
            "reply" to "",
        )
        assertTrue(validator.validate(json.valueToTree(base)).isEmpty())
        for (invalid in listOf(
            base - "scope", base + ("scope" to "OK"),
            base + ("worker" to "W1"), base + ("recipient" to "OPENING"), base + ("minutes" to "60"),
            base + ("minutes" to 10), base + ("kind" to "SCENE"), base - "reply", base + ("development" to "private"),
            base + ("reply" to "а".repeat(201)), base + ("reply" to "да\nнет"),
        )) {
            assertTrue(validator.validate(json.valueToTree(invalid)).isNotEmpty())
        }
        assertTrue(validator.validate(json.valueToTree(base + ("reply" to "а".repeat(200)))).isEmpty())
    }

    @Test
    fun `assessment prompt distinguishes readiness risk ambiguity and confirmation`() {
        val task = instruction(captureWorkRequest(StoryRole.GM, context))
        val phrases = listOf(
            "LOCAL_DUTY", "UNCLEAR", "REFUSE", "RISK", "remainingMinutes", "неоднознач", "подтвержден", "данные игры", "не запускает",
        )
        for (phrase in phrases) {
            assertTrue(task.contains(phrase, ignoreCase = true), phrase)
        }
        assertFalse(task.contains("развей"))
    }
}

class LocalStoryAdapterWorkIntentTest {
    @Test
    fun `work activity requires both valid supplied workers and beneficiaries`() {
        val valid = """{"activities":["SHORT","WORK","WORK_FORGED"],"workers":{"W1":{"person":"Лира","work":"Помощь"}},
            "beneficiaries":{"AID_SECOND":{"person":"Дина","need":"Помощь"}}}"""
        val request = captureWorkRequest(StoryRole.ACTIVITY, valid)
        assertEquals(listOf("SHORT", "WORK", "NONE", "ASK"), choices(request, "kind"))
        assertEquals(listOf("kind", "reply"), schema(request)["required"].map { it.asText() })
        for (bad in listOf(valid.replace("W1", "W0"), valid.replace("AID_SECOND", "FOURTH"), valid.replace("\"Лира\"", "\" \""))) {
            assertEquals(listOf("SHORT", "NONE", "ASK"), choices(captureWorkRequest(StoryRole.ACTIVITY, bad), "kind"))
        }
        assertEquals(listOf("NONE", "ASK"), choices(captureWorkRequest(StoryRole.ACTIVITY, """{"activities":["WORK"]}"""), "kind"))
        assertTrue(instruction(request).contains("WORK —"))
        assertTrue(instruction(request).contains("не HIRE_*"))
        assertTrue(instruction(request).contains("неоднозначен"))
    }

    @Test
    fun `own work topic stays in question only and does not override contracts topic`() {
        val request =
            captureWorkRequest(
                StoryRole.GM,
                """{"current":{"kind":"QUESTION"},"serviceTopics":{"MY_HIRES":"Договоры","MY_WORK":"Поручения"}}""",
            )
        assertEquals(listOf("ANSWER", "MY_HIRES", "MY_WORK"), choices(request, "kind"))
        assertTrue(instruction(request).contains("MY_WORK"))
        assertTrue(instruction(request).contains("поручени"))
        val blankTopic = """{"current":{"kind":"QUESTION"},"serviceTopics":{"MY_WORK":" "}}"""
        assertEquals(listOf("ANSWER"), choices(captureWorkRequest(StoryRole.GM, blankTopic), "kind"))
        val ordinary = """{"current":{"kind":"FREE"},"serviceTopics":{"MY_WORK":"Поручения"}}"""
        assertEquals(listOf("SCENE", "ANSWER", "ASK", "RULE"), choices(captureWorkRequest(StoryRole.GM, ordinary), "kind"))
    }

    @Test
    fun `neutral local services constrain gm narration without leaking into other roles`() {
        val context = """{"localServices":[{"person":"Дина","minute":10}]}"""
        val task = instruction(captureWorkRequest(StoryRole.GM, context))
        assertTrue(task.contains("localServices"))
        assertTrue(task.contains("заказчик"))
        assertTrue(task.contains("долг"))
        for (role in listOf(StoryRole.ARCHITECT, StoryRole.ACTIVITY, StoryRole.CHECK, StoryRole.TACTIC)) {
            assertFalse(instruction(captureWorkRequest(role, context)).contains("localServices"))
        }
    }
}

private fun schema(request: JsonNode) = request["response_format"]["json_schema"]["schema"]
private fun choices(request: JsonNode, field: String) = schema(request)["properties"][field]["enum"].map { it.asText() }
private fun instruction(request: JsonNode) = request["messages"][0]["content"].asText()

private fun captureWorkRequest(role: StoryRole, context: String): JsonNode {
    val json = ObjectMapper()
    var request: JsonNode? = null
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.createContext("/v1/chat/completions") { exchange ->
        request = json.readTree(exchange.requestBody)
        val response = """{"choices":[{"finish_reason":"stop","message":{"content":"{}"}}]}""".toByteArray()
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
