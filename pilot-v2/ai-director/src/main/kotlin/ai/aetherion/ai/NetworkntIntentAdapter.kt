package ai.aetherion.ai

import com.fasterxml.jackson.core.JsonFactory
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.core.StreamReadConstraints
import com.fasterxml.jackson.core.StreamReadFeature
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.networknt.schema.JsonSchemaFactory
import com.networknt.schema.SpecVersion

/** Untrusted text may yield a proposal. This adapter has no execution or persistence port. */
class NetworkntIntentAdapter : IntentPort {
    private val mapper = ObjectMapper(
        JsonFactory.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .streamReadConstraints(
                StreamReadConstraints.builder().maxNestingDepth(8).maxStringLength(1024).maxNumberLength(32).build(),
            ).build(),
    ).enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
    private val schema = requireNotNull(javaClass.getResourceAsStream("/intent-proposal-v1.schema.json")).use {
        JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012).getSchema(it)
    }

    override fun decode(json: String, source: SpeechSource): IntentResult {
        if (json.length > MAX_BYTES || json.toByteArray().size > MAX_BYTES) return IntentResult.Rejected(Refusal.SIZE)
        return try {
            val node = mapper.readTree(json)
            if (node == null || !node.isObject || schema.validate(node).isNotEmpty()) {
                IntentResult.Rejected(Refusal.SCHEMA)
            } else {
                review(node, source)
            }
        } catch (_: JsonProcessingException) {
            IntentResult.Rejected(Refusal.MALFORMED)
        } catch (_: IllegalArgumentException) {
            IntentResult.Rejected(Refusal.SCHEMA)
        }
    }

    private fun review(node: JsonNode, source: SpeechSource): IntentResult {
        if (node["actor"].textValue() != source.seat.raw || node["raw"].textValue() != source.words) {
            return IntentResult.Rejected(Refusal.SOURCE)
        }
        return IntentResult.Review(source, classify(node), node["confidence"]?.doubleValue())
    }

    private fun classify(node: JsonNode): Proposal =
        when (node["kind"].textValue()) {
            "QUESTION" -> Proposal.Question
            "DISCUSSION" -> Proposal.Discussion
            "CANCEL" -> Proposal.CancelRequest
            "CLARIFY" -> Proposal.Clarify(requireNotNull(node.detail("clarification_question")))
            "INTENT" -> node["intent"].let {
                Proposal.AwaitConfirmation(
                    IntentVerb.valueOf(it["type"].textValue()),
                    it.detail("direction"),
                    it.detail("target"),
                    it.detail("method"),
                )
            }
            else -> throw IllegalArgumentException("Unknown proposal type")
        }

    private fun JsonNode.detail(field: String): String? = get(field)?.textValue()?.also { value ->
        require(value.isNotBlank() && value.none(Char::isISOControl))
    }

    private companion object {
        const val MAX_BYTES = 65536
    }
}
