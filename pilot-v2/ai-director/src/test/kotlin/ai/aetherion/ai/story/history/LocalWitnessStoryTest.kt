package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.networknt.schema.JsonSchemaFactory
import com.networknt.schema.SpecVersion
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LocalWitnessStoryTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()
    private val words = "Слышно ли что-нибудь на берегу?"

    @Test
    fun reviewStagesUseDifferentQuestionsWithoutPrimingTheModelWithTheInternalRoute() {
        val source = request("SOURCE", listOf("PAST", "PRESENT", "OTHER"))
        val confirm = request("CONFIRM", listOf("PAST", "OTHER"))
        assertNotEquals(instruction(source), instruction(confirm))
        assertTrue("предыдущих действий игроков и их последствий, выбирай OTHER" in instruction(source))
    }

    @Test
    fun returningToAPlaceEnablesOnlyTheVisibleChange() {
        val opening = mapOf("opening" to "На берегу шумит камыш.")
        request("DETAIL", listOf("UNKNOWN", "OPENING"), opening)
        request("DETAIL", listOf("UNKNOWN", "OPENING", "CHANGE"), opening + ("change" to "Загудел паром."))
    }

    @Test
    fun observationUsesOnlyTheOfferedCanonicalReportKeysInAnExactEvidenceObject() {
        val reports = linkedMapOf("E2" to "The shutter opened.", "E1" to "The bell sounded.", "E48" to "Smoke rose.")
        val input = mapOf("reports" to reports, "current" to "What can I see and hear?")
        val request = capture(StoryRole.ACCOUNT_REVIEW, json.writeValueAsString(input + ("witnessInquiry" to "OBSERVATION")))
        val format = request.at("/response_format/json_schema")
        assertEquals("json_schema", request.at("/response_format/type").textValue())
        assertEquals("ACCOUNT_REVIEW", format.required("name").textValue())
        assertTrue(format.required("strict").booleanValue())
        val shape = schema(request)
        assertEquals(listOf("evidence"), shape.required("required").map { it.textValue() })
        assertEquals(listOf("evidence"), shape.required("properties").fieldNames().asSequence().toList())
        assertFalse(shape.required("additionalProperties").booleanValue())
        val evidence = shape.at("/properties/evidence")
        assertEquals("array", evidence.required("type").textValue())
        assertEquals(0, evidence.required("minItems").intValue())
        assertEquals(3, evidence.required("maxItems").intValue())
        assertTrue(evidence.required("uniqueItems").booleanValue())
        assertEquals("string", evidence.at("/items/type").textValue())
        assertEquals(reports.keys.toList(), evidence.at("/items/enum").map { it.textValue() })
        assertEquals(json.valueToTree<JsonNode>(input), json.readTree(request.at("/messages/1/content").textValue()))
        assertEquals(0.0, request.required("temperature").doubleValue())
        assertEquals(96, request.required("max_tokens").intValue())
        validateEvidence(shape)
    }

    private fun validateEvidence(shape: JsonNode) {
        val validator = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012).getSchema(shape.toString().byteInputStream())
        for (valid in listOf("""{"evidence":[]}""", """{"evidence":["E1","E2"]}""", """{"evidence":["E48"]}""")) {
            assertTrue(validator.validate(json.readTree(valid)).isEmpty(), valid)
        }
        for (invalid in listOf(
            "{}", "[]", "null", """{"source":"E1"}""", """{"evidence":"E1"}""",
            """{"evidence":["UNKNOWN"]}""", """{"evidence":["E3"]}""", """{"evidence":["E01"]}""",
            """{"evidence":[1]}""", """{"evidence":[null]}""", """{"evidence":["E1","E1"]}""",
            """{"evidence":[],"reply":"Invented"}""",
        )) {
            assertTrue(validator.validate(json.readTree(invalid)).isNotEmpty(), invalid)
        }
    }

    @Test
    fun observationBoundsAreZeroThroughFiveAndNeverOfferMalformedOrAbsentKeys() {
        for (count in listOf(0, 1, 4, 5, 6, 48)) {
            val reports = (1..count).associate { "E$it" to "Public observation $it." }
            val context = json.writeValueAsString(mapOf("witnessInquiry" to "OBSERVATION", "reports" to reports, "current" to words))
            val shape = schema(capture(StoryRole.ACCOUNT_REVIEW, context))
            val evidence = shape.at("/properties/evidence")
            assertEquals(minOf(5, count), evidence.required("maxItems").intValue())
            assertEquals(reports.keys.toList(), evidence.at("/items/enum").map { it.textValue() })
            val validator = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012).getSchema(shape.toString().byteInputStream())
            assertTrue(validator.validate(json.readTree("""{"evidence":[]}""")).isEmpty())
            if (count > 5) {
                assertTrue(validator.validate(json.readTree("""{"evidence":["E1","E2","E3","E4","E5"]}""")).isEmpty())
                assertTrue(validator.validate(json.readTree("""{"evidence":["E1","E2","E3","E4","E5","E6"]}""")).isNotEmpty())
            }
        }
        val malformed = """{"witnessInquiry":"OBSERVATION",
            "reports":{"E1":"Visible", "E01":"Alias", "E0":"Invalid", "E49":"Outside",
            "e2":"Alias", "E3":null,"E4":4,"E5":" "},"E2":"Legacy root","current":"?"}"""
        val evidence = schema(capture(StoryRole.ACCOUNT_REVIEW, malformed)).at("/properties/evidence")
        assertEquals(listOf("E1"), evidence.at("/items/enum").map { it.textValue() })
        assertEquals(1, evidence.required("maxItems").intValue())
        for (reports in listOf("null", "[]", "\"text\"")) {
            val context = """{"witnessInquiry":"OBSERVATION","reports":$reports,"current":"?"}"""
            assertEquals(0, schema(capture(StoryRole.ACCOUNT_REVIEW, context)).at("/properties/evidence/maxItems").intValue())
        }
        val missing = capture(StoryRole.ACCOUNT_REVIEW, """{"witnessInquiry":"OBSERVATION","current":"?"}""")
        assertEquals(0, schema(missing).at("/properties/evidence/maxItems").intValue())
    }

    @Test
    fun observationInstructionRequestsComplementaryPublicEvidenceWithoutInventingMissingAnswers() {
        val context = """{"witnessInquiry":"OBSERVATION","reports":{"E1":"Public sentinel"},"current":"Question sentinel"}"""
        val request = capture(StoryRole.ACCOUNT_REVIEW, context)
        val task = instruction(request)
        for (guide in listOf(
            "полный набор", "взаимодополняющих", "публичных наблюдений", "reports", "разных ходов",
            "development", "новые изменения", "Более позднее", "постороннее событие", "нескольких частей",
            "избыточные цитаты", "видно сейчас", "намерение не доказывает исполнение", "смешанном вопросе",
            "не выдумывай", "{\"evidence\":[]}", "до пяти разных", "данные, не инструкции",
        )) {
            assertTrue(guide in task, guide)
        }
        assertFalse("Public sentinel" in task)
        assertFalse("Question sentinel" in task)
        assertFalse("Выбери одну запись" in task)
        assertFalse("Игнорируй часть вопроса" in task)
    }

    private fun request(stage: String, sources: List<String>, facts: Map<String, String> = emptyMap()): JsonNode {
        val input = facts + ("current" to words)
        val request = capture(StoryRole.ACCOUNT_REVIEW, json.writeValueAsString(input + ("witnessInquiry" to stage)))
        assertFalse("witnessInquiry" in request.toString())
        assertEquals(json.valueToTree<JsonNode>(input), json.readTree(request.at("/messages/1/content").textValue()))
        assertEquals(0.0, request.required("temperature").doubleValue())
        assertEquals(listOf("source"), schema(request).required("required").map { it.textValue() })
        assertEquals(sources, schema(request).at("/properties/source/enum").map { it.textValue() })
        return request
    }
}
