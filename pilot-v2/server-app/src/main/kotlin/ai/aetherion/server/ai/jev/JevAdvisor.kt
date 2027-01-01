package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import java.math.BigDecimal
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Scenario boundary for [JevAdvisor]: owns eligibility, public facts, questions and interpretation.
 * The advisor owns provider-envelope validation and fallback; scenarios never apply game-state changes.
 */
internal sealed interface JevScenario {
    val role: StoryRole
    val oncePerCommand: Boolean get() = true

    /** Returns no assessment when advice is inapplicable; receives a copy of the GM context for safe preparation. */
    fun prepare(scene: ObjectNode): JevAssessment?
}

/** Couples a state/questions batch with its scenario-specific interpretation of verified provider answers. */
internal class JevAssessment(val batch: Map<String, Any>, val interpret: (JsonNode, Boolean) -> JevHint?)

/** Closed advisory fields added only when advice is enabled and the original GM context does not already contain them. */
internal sealed class JevHint(val field: String, val value: Any) {
    /** Tactical preferences interpreted by [JevTactics]; the GM still selects a legal action locally. */
    class Tactic(maneuvers: Map<String, Any>) : JevHint("tacticalAdvice", maneuvers)

    /** A social signal for the named resident, without granting authority to mutate that resident. */
    class Resident(person: String, signal: JevSocialSignal) : JevHint("socialAdvice", mapOf("person" to person, "signal" to signal.name))

    /** Requests local review of a parley need without supplying a predetermined outcome. */
    object Need : JevHint("parleyAdvice", "REVIEW_NEED")
}

/**
 * Shared [StoryPort] decorator for scenario advice, strict answer validation and fallback to the original context.
 * One instance owns one command's attempt guard. Only the GM decides; its exceptions propagate without retry.
 */
internal class JevAdvisor(
    private val gm: StoryPort,
    private val scenario: JevScenario,
    private val advise: Boolean,
    private val evaluate: (ByteArray) -> ByteArray?,
) : StoryPort {
    private val attempted = AtomicBoolean()

    /** Advises only the scenario's role, then invokes the GM exactly once with enriched or original public context. */
    override fun propose(role: StoryRole, publicContext: String): String {
        val context = if (role == scenario.role) safeAdvice(publicContext) else null
        return gm.propose(role, context ?: publicContext)
    }

    private fun safeAdvice(original: String): String? = try {
        assess(original)
    } catch (e: Exception) {
        jevAdviceUnavailable(JevAdviceBoundary.SCENARIO, e)
        null
    }

    private fun assess(original: String): String? {
        val scene = trialJson.readTree(original) as ObjectNode
        val assessment = scenario.prepare(scene.deepCopy()) ?: return null
        if (scenario.oncePerCommand && !attempted.compareAndSet(false, true)) return null
        val answers = jevAnswers(assessment.batch, evaluate) ?: return null
        val hint = assessment.interpret(answers, advise) ?: return null
        if (!advise || scene.has(hint.field)) return null
        return scene.set<ObjectNode>(hint.field, trialJson.valueToTree(hint.value)).toString()
    }
}

/**
 * One provider boundary shared by scenario decorators and whole-object presentation selection.
 * Every answer is admitted before interpretation; [JevChoiceDecision] owns complete Choice distribution validation.
 */
internal fun jevAnswers(batch: Map<String, Any>, evaluate: (ByteArray) -> ByteArray?): JsonNode? {
    require(batch.keys == setOf("state", "questions"))
    val request = trialJson.valueToTree<ObjectNode>(batch).put("model", JEV_MODEL)
    val questions = request.required("questions")
    require(questions.isObject && !questions.isEmpty)
    val raw = evaluate(trialJson.writeValueAsBytes(request)) ?: return null
    require(raw.size in 1..32768)
    val result = jevJson.readTree(raw)
    require(result.required("model").textValue() == "typesafe/jev-1.16-20261216")
    val answers = result.required("answers")
    require(answers.isObject && answers.size() == questions.size())
    questions.fields().forEach { (key, question) ->
        val answer = answers.required(key)
        val type = question.required("type").textValue()
        require(type != null && answer.required("type").textValue() == type)
        when (type) {
            "noul" -> noulScore(answer)
            "choice" -> {
                val criteria = question.required("criteria")
                require(criteria.isObject)
                JevChoiceDecision.read(answer, criteria.fieldNames().asSequence().toSet())
            }
            else -> error("Unsupported Jev question type")
        }
    }
    return answers
}

internal val jevJson = trialJson.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)

/** Validates a typed bounded probability shared by scenario interpreters; no coercion of missing or textual scores. */
internal fun noulScore(answer: JsonNode): BigDecimal {
    require(answer.path("type").textValue() == "noul")
    return JevProbability.read(answer.path("noul")).value
}

private val credential = Regex(
    """(?iu)(?:(?<![\p{L}\p{N}])sk-|sk-or-v1-|gh[pousr]_|bearer\s|парол|password|api[_ -]?key|""" +
        """token(?!\s+of\s+\p{L})|токен|PRIVATE KEY|://)""",
)

/** Admits bounded nonblank public text and rejects credential-like content before scenario provider requests. */
internal fun JevScenario.publicText(value: JsonNode): String? = publicJevText(value, 800)

/** Shared bounded text admission; presentation scenarios cannot send credential-like input to Jev. */
internal fun publicJevText(value: JsonNode, limit: Int): String? = value.textValue()?.takeIf {
    it.isNotBlank() && it.length <= limit && !credential.containsMatchIn(it)
}
