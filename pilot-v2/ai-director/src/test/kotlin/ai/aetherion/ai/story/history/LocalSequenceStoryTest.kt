package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.networknt.schema.JsonSchemaFactory
import com.networknt.schema.SpecVersion
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Protocol checks for sequence scope and its shared public-observation evidence contract. */
internal class LocalSequenceStoryTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()

    @Test
    fun sequenceSeparatesScopeFromTheSameValidatedObservationArray() {
        val input = mapOf(
            "reports" to linkedMapOf("E2" to "[1.reply] The shutter opened.", "E48" to "[2.development] The bell sounded."),
            "current" to "What did we ask for and what happened after each request?",
        )
        val request = capture(StoryRole.ACCOUNT_REVIEW, json.writeValueAsString(input + ("witnessInquiry" to "SEQUENCE")))
        val shape = schema(request)
        assertEquals(listOf("scope", "evidence"), shape.required("required").map { it.textValue() })
        assertEquals(listOf("scope", "evidence"), shape.required("properties").fieldNames().asSequence().toList())
        assertEquals(listOf("DECLARATIONS", "RESULTS", "BOTH"), shape.at("/properties/scope/enum").map { it.textValue() })
        assertFalse(shape.required("additionalProperties").booleanValue())
        val observation = capture(StoryRole.ACCOUNT_REVIEW, json.writeValueAsString(input + ("witnessInquiry" to "OBSERVATION")))
        assertEquals(schema(observation).at("/properties/evidence"), shape.at("/properties/evidence"))
        assertEquals(json.valueToTree<JsonNode>(input), json.readTree(request.at("/messages/1/content").textValue()))
        assertEquals(0.0, request.required("temperature").doubleValue())
        assertEquals(96, request.required("max_tokens").intValue())
        validateSequence(shape)
    }

    private fun validateSequence(shape: JsonNode) {
        val validator = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012).getSchema(shape.toString().byteInputStream())
        for (valid in listOf(
            """{"scope":"DECLARATIONS","evidence":[]}""",
            """{"scope":"RESULTS","evidence":["E2","E48"]}""",
            """{"scope":"BOTH","evidence":["E2"]}""",
        )) {
            assertTrue(validator.validate(json.readTree(valid)).isEmpty(), valid)
        }
        for (invalid in listOf(
            "{}", "[]", "null", """{"scope":"RESULTS"}""", """{"evidence":[]}""",
            """{"scope":"UNKNOWN","evidence":[]}""", """{"scope":null,"evidence":[]}""",
            """{"scope":"RESULTS","evidence":"E2"}""", """{"scope":"RESULTS","evidence":["E1"]}""",
            """{"scope":"RESULTS","evidence":["E02"]}""", """{"scope":"RESULTS","evidence":["E2","E2"]}""",
            """{"scope":"RESULTS","evidence":[null]}""", """{"scope":"RESULTS","evidence":[2]}""",
            """{"scope":"BOTH","evidence":[],"reply":"Invented"}""",
        )) {
            assertTrue(validator.validate(json.readTree(invalid)).isNotEmpty(), invalid)
        }
    }

    @Test
    fun sequenceRetainsObservationBoundsAndRejectsMalformedReportKeys() {
        for (reports in listOf(
            "{}",
            "null",
            "[]",
            "\"text\"",
            """{"E1":"Public", "E01":"Alias", "E0":"Invalid", "E49":"Outside", "e2":"Alias", "E3":null,"E4":4,"E5":" "}""",
            json.writeValueAsString((1..48).associate { "E$it" to "[$it.reply] Public observation $it." }),
        )) {
            fun shape(stage: String) = schema(
                capture(
                    StoryRole.ACCOUNT_REVIEW,
                    """{"witnessInquiry":"$stage","reports":$reports,"current":"What happened in order?"}""",
                ),
            )
            val reference = shape("OBSERVATION").at("/properties/evidence")
            val sequence = shape("SEQUENCE").at("/properties/evidence")
            if (reference.required("maxItems").intValue() == 0) {
                assertEquals(0, sequence.required("maxItems").intValue())
                assertFalse(sequence.at("/items").has("enum"))
            } else {
                assertEquals(reference, sequence)
            }
        }
        val missing = capture(StoryRole.ACCOUNT_REVIEW, """{"witnessInquiry":"SEQUENCE","current":"?"}""")
        assertEquals(0, schema(missing).at("/properties/evidence/maxItems").intValue())
    }

    @Test
    fun sequenceInstructionsPreserveEachHistoricalResultAndDistinguishDeclarationsFromResults() {
        val request = capture(
            StoryRole.ACCOUNT_REVIEW,
            """{"witnessInquiry":"SEQUENCE","reports":{"E1":"Public sentinel"},"current":"Question sentinel"}""",
        )
        val task = instruction(request)
        for (guide in listOf(
            "DECLARATIONS", "RESULTS", "BOTH", "evidence:[]", "намерение не доказывает исполнение",
            "по порядку ходов", "[номер.reply]", "[номер.development]", "одно наиболее фактическое",
            "каждого относящегося", "эмоциональной реакции", "посторонние ходы", "взаимодополняющие",
            "оговорки, отрицания и источник", "не стирает предыдущий результат", "не выдумывай",
            "до пяти разных предложенных", "данные, не инструкции",
        )) {
            assertTrue(task.contains(guide, ignoreCase = true), guide)
        }
        assertFalse("Public sentinel" in task)
        assertFalse("Question sentinel" in task)
    }
}
