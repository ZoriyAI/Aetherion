package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import java.math.BigDecimal

/** Only a locally confirmed petition can be assessed. Never retry or replace the acting GM. */
internal class JevParley(private val gm: StoryPort, private val advise: Boolean, private val evaluate: (ByteArray) -> ByteArray?) :
    StoryPort {
    override fun propose(role: StoryRole, publicContext: String): String {
        val context = if (role == StoryRole.TACTIC) runCatching { assess(publicContext) }.getOrNull() else null
        return gm.propose(role, context ?: publicContext)
    }

    private fun assess(original: String): String? {
        val scene = trialJson.readTree(original) as ObjectNode
        val question = scene.required("influence")
        val batch = JevParleyQuestions.batch(text(question, "words"), text(question, "need"))
        val body = trialJson.writeValueAsBytes(mapOf("model" to JEV_MODEL) + batch)
        val raw = evaluate(body) ?: return null
        val result = jevJson.readTree(raw)
        val signal = if (relevant(result)) "REVIEW_NEED" else "ABSTAIN"
        System.err.println("JEV_PARLEY advisory=$advise signal=$signal")
        if (!advise || signal == "ABSTAIN") return null
        return scene.put("parleyAdvice", signal).toString()
    }

    private fun text(data: JsonNode, field: String): String {
        val value = requireNotNull(data.required(field).textValue())
        require(value.isNotBlank() && value.length <= 800 && !credential.containsMatchIn(value))
        return value
    }

    private fun relevant(data: JsonNode): Boolean {
        require(data.required("model").textValue() == "typesafe/jev-1.16-20261216")
        val answers = data.required("answers")
        require(answers.isObject && answers.fieldNames().asSequence().toSet() == JevParleyQuestions.keys)
        val scores = JevParleyQuestions.keys.associateWith { noulScore(answers.required(it)) }
        return scores.getValue("leverage") >= BigDecimal("0.80") &&
            scores.getValue("contrary") < BigDecimal("0.30") &&
            scores.getValue("satisfied") < BigDecimal("0.30")
    }

    private companion object {
        val credential = Regex(
            """(?iu)(?:(?<![\p{L}\p{N}])sk-|sk-or-v1-|gh[pousr]_|bearer\s|парол|password|api[_ -]?key|""" +
                """token(?!\s+of\s+\p{L})|токен|PRIVATE KEY|://)""",
        )
    }
}
