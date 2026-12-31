package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.networknt.schema.JsonSchemaFactory
import com.networknt.schema.SpecVersion
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** History selector instructions preserve related evidence within the existing bounded protocol. */
internal class LocalHistoricalEvidenceStoryTest : LocalStoryRequestFixture() {
    private val json = ObjectMapper()

    @Test
    fun bothHistorySelectorsKeepCorrectionsAndQualificationsTogetherInsteadOfRequiringOneKeyPerTurn() {
        val reports = linkedMapOf(
            "E1" to "[1.reply] The gate opened.",
            "E2" to "[1.development] Correction: only its outer panel opened; the passage stayed blocked.",
            "E3" to "[2.reply] A witness reported light behind the gate.",
            "E4" to "[2.development] The witness did not confirm that anyone passed through.",
            "E5" to "[3.reply] The outer panel closed again.",
        )
        for (stage in listOf("SEQUENCE", "COMPACT_SEQUENCE")) {
            val request = historyRequest(stage, reports)
            val task = instruction(request)
            for (guide in listOf(
                "Обычно выбери одно", "взаимодополняющие наблюдения", "все необходимые связанные записи",
                "из reply и development", "и для RESULTS, и для BOTH", "оговорки, отрицания и источник",
                "исправления и уточнения", "не отделяй утверждение", "ограничивают, отрицают или исправляют",
                "по порядку ходов", "до пяти разных предложенных ключей",
            )) {
                assertTrue(guide in task, "$stage: $guide")
            }
            assertFalse("ровно одно" in task, stage)
            assertFalse("строго по одному" in task, stage)
            assertFalse("The gate opened" in task, stage)
            validateRelatedEvidence(request, stage)
        }
    }

    @Test
    fun bothHistorySelectorsAbstainWhenNecessaryEvidenceCannotFitTheFiveKeyContract() {
        val reports = (1..6).associate { index ->
            "E$index" to "[1.development] Necessary qualification $index."
        }
        for (stage in listOf("SEQUENCE", "COMPACT_SEQUENCE")) {
            val request = historyRequest(stage, reports)
            val task = instruction(request)
            assertTrue("полный необходимый набор нельзя вместить в пять ключей" in task, stage)
            assertTrue("нельзя выбрать без искажения смысла" in task, stage)
            assertTrue("верни evidence:[] вместо частичного ответа" in task, stage)
            val shape = schema(request)
            assertEquals(5, shape.at("/properties/evidence/maxItems").intValue(), stage)
            assertTrue(shape.at("/properties/evidence/uniqueItems").booleanValue(), stage)
            assertEquals(reports.keys.toList(), shape.at("/properties/evidence/items/enum").map { it.textValue() }, stage)
            val validator = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012)
                .getSchema(shape.toString().byteInputStream())
            fun answer(keys: List<String>) = json.valueToTree<JsonNode>(
                if (stage == "SEQUENCE") mapOf("scope" to "RESULTS", "evidence" to keys) else mapOf("evidence" to keys),
            )
            assertTrue(validator.validate(answer(emptyList())).isEmpty(), stage)
            assertFalse(validator.validate(answer(reports.keys.toList())).isEmpty(), stage)
        }
    }

    private fun validateRelatedEvidence(request: JsonNode, stage: String) {
        val shape = schema(request)
        val validator = JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012)
            .getSchema(shape.toString().byteInputStream())
        val evidence = listOf("E1", "E2", "E3", "E4", "E5")
        val answer = if (stage == "SEQUENCE") {
            mapOf("scope" to "BOTH", "evidence" to evidence)
        } else {
            mapOf("evidence" to evidence)
        }
        assertTrue(validator.validate(json.valueToTree<JsonNode>(answer)).isEmpty(), stage)
        assertEquals(
            if (stage == "SEQUENCE") listOf("scope", "evidence") else listOf("evidence"),
            shape.required("required").map { it.textValue() },
        )
        assertFalse(shape.required("additionalProperties").booleanValue(), stage)
    }

    private fun historyRequest(stage: String, reports: Map<String, String>): JsonNode = capture(
        StoryRole.ACCOUNT_REVIEW,
        json.writeValueAsString(
            mapOf(
                "witnessInquiry" to stage,
                "reports" to reports,
                "current" to "What did we request, and what actually happened in order?",
            ),
        ),
    )
}
