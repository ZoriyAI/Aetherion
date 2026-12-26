package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** Optional, non-authoritative input to the local GM. Never substitute a decision on its behalf. */
internal class JevTactics(private val gm: StoryPort, private val evaluate: (ByteArray) -> ByteArray?) : StoryPort {
    override fun propose(role: StoryRole, publicContext: String): String {
        val context = if (role == StoryRole.TACTIC) advised(publicContext) else publicContext
        return gm.propose(role, context)
    }

    private fun advised(original: String): String {
        return try {
            val scene = trialJson.readTree(original) as ObjectNode
            val options = JevOptions.from(scene) ?: return original
            val raw = evaluate(options.request()) ?: return original
            val advice = options.advice(trialJson.readTree(raw))
            if (advice.isEmpty()) {
                System.err.println("JEV_ADVICE abstained")
                original
            } else {
                scene.set<JsonNode>("tacticalAdvice", trialJson.valueToTree(advice))
                System.err.println("JEV_ADVICE accepted")
                scene.toString()
            }
        } catch (_: Exception) {
            System.err.println("JEV_ADVICE unavailable")
            original
        }
    }
}

// Only closed-vocabulary descriptions cross the provider boundary. Targets are resolved locally.
private enum class Maneuver(val meaning: String) {
    STRIKE("Make an unarmed attack against an adjacent foe"),
    APPROACH("Step toward a foe, without attacking yet"),
    RETREAT("Step away from a foe, with no guarantee of avoiding opportunity attacks"),
    DISENGAGE("Spend the action to prevent opportunity attacks during later movement this turn"),
    STAND("Stand up from prone"),
}

private class JevOptions(private val feet: Int, private val moves: List<Maneuver>) {
    private val questions = buildMap {
        moves.indices.forEach { i ->
            put("pressure$i", question(i, "immediately attack or close distance to a foe"))
            put("safety$i", question(i, "prepare a protected withdrawal or safely increase distance from a foe"))
        }
    }

    private fun question(index: Int, purpose: String) = mapOf(
        "type" to "noul",
        "instructions" to "Does option k$index $purpose?",
        "criteria" to mapOf("true" to "Clearly meets this purpose.", "false" to "Does not, uncertain, or needs another step first."),
    )

    fun request(): ByteArray {
        val options = moves.mapIndexed { i, move -> "k$i " + move.meaning }.joinToString(". ")
        val state = "The nearest foe is $feet feet away. Allowed alternatives: $options."
        return trialJson.writeValueAsBytes(mapOf("model" to JEV_MODEL, "state" to state, "questions" to questions))
    }

    fun advice(result: JsonNode): Map<String, Any> {
        require(result.path("model").textValue() == "typesafe/jev-1.16-20261216")
        val answers = result.path("answers")
        require(answers.isObject && answers.fieldNames().asSequence().toSet() == questions.keys)
        val scores = questions.keys.associateWith { key ->
            val value = answers.path(key)
            require(value.path("type").textValue() == "noul")
            val score = value.path("noul")
            require(score.isNumber && score.doubleValue() in 0.0..1.0)
            score.doubleValue()
        }
        return buildMap {
            for (purpose in listOf("pressure", "safety")) {
                val supported = moves.indices.filter { scores.getValue(purpose + it) >= 0.70 }
                if (supported.isNotEmpty()) put(purpose, supported.map { moves[it].name })
            }
            if (isNotEmpty()) put("note", "Оценки давления и защиты. Учти цель жителя, можешь игнорировать. Выбери сам из battle.legal.")
        }
    }

    companion object {
        private val target = Regex("p[1-4]")

        fun from(scene: ObjectNode): JevOptions? {
            val battle = scene.path("battle")
            if (!scene.path("current").isNull || battle.path("next").textValue() != "npc") return null
            if (battle.path("ended").asBoolean(true) || battle.path("reaction").asBoolean(true)) return null
            val feet = battle.path("distance")
            require(feet.isInt && feet.intValue() in 0..10000)
            val legal = battle.path("legal")
            require(legal.isArray)
            val moves = legal.mapNotNull { option(it.textValue()) }.distinct().sortedBy { it.ordinal }
            return if (moves.size > 1) JevOptions(feet.intValue(), moves) else null
        }

        private fun option(key: String): Maneuver? {
            // Group movement can also be relative to an ally, which is outside these questions.
            if (':' in key && !target.matches(key.substringAfter(':'))) return null
            return Maneuver.entries.find { it.name == key.substringBefore(':') }
        }
    }
}
