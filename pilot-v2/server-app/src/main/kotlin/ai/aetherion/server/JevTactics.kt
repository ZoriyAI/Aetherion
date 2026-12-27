package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import java.math.BigDecimal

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
            val advice = options.advice(jevJson.readTree(raw))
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

// Keep the exact provider decimal through range checks and the advice threshold.
internal val jevJson = trialJson.reader().with(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)

internal fun noulScore(answer: JsonNode): BigDecimal {
    require(answer.path("type").textValue() == "noul")
    val score = answer.path("noul")
    require(score.isNumber)
    return score.decimalValue().also { require(it in BigDecimal.ZERO..BigDecimal.ONE) }
}

// Only closed-vocabulary descriptions cross the provider boundary. Targets are resolved locally.
private enum class Maneuver(val meaning: String) {
    STRIKE("Make an unarmed attack against an adjacent foe"),
    APPROACH("Step toward a foe, without attacking yet"),
    RETREAT("Step away from a foe, with no guarantee of avoiding opportunity attacks"),
    DISENGAGE("Spend the action to prevent opportunity attacks during later movement this turn"),
    STAND("Stand up from prone"),
}

private data class JevMove(val maneuver: Maneuver, val target: String?) {
    val movement get() = maneuver == Maneuver.APPROACH || maneuver == Maneuver.RETREAT
}

private enum class TacticalPurpose(val key: String, val predicate: String) {
    PRESSURE("pressure", "immediately attack or close distance to a foe"),
    SAFETY("safety", "prepare a protected withdrawal or safely increase distance from a foe"),
}

// One binding generates both the outbound question and the exact local interpretation.
private data class TacticalNoul(val purpose: TacticalPurpose, val maneuver: Maneuver, val index: Int) {
    val key = purpose.key + index

    fun wire() = mapOf(
        "type" to "noul",
        "instructions" to "Does option k$index ${purpose.predicate}?",
        "criteria" to mapOf("true" to "Clearly meets this purpose.", "false" to "Does not, uncertain, or needs another step first."),
    )
}

private class JevOptions(private val feet: Int, private val moves: List<Maneuver>) {
    private val bindings = moves.flatMapIndexed { index, move ->
        TacticalPurpose.entries.map { TacticalNoul(it, move, index) }
    }
    private val questions = bindings.associate { it.key to it.wire() }

    fun request(): ByteArray {
        val options = moves.mapIndexed { i, move -> "k$i " + move.meaning }.joinToString(". ")
        val state = "The nearest foe is $feet feet away. Allowed alternatives: $options."
        return trialJson.writeValueAsBytes(mapOf("model" to JEV_MODEL, "state" to state, "questions" to questions))
    }

    fun advice(result: JsonNode): Map<String, Any> {
        require(result.path("model").textValue() == "typesafe/jev-1.16-20261216")
        val answers = result.path("answers")
        require(answers.isObject && answers.fieldNames().asSequence().toSet() == questions.keys)
        val supported = bindings.filter { noulScore(answers.path(it.key)) >= supportThreshold }
        return buildMap {
            putAll(supported.groupBy({ it.purpose.key }, { it.maneuver.name }))
            if (isNotEmpty()) put("note", "Оценки давления и защиты. Учти цель жителя, можешь игнорировать. Выбери сам из battle.legal.")
        }
    }

    companion object {
        private val target = Regex("p[1-4]")
        private val supportThreshold = BigDecimal("0.70")

        fun from(scene: ObjectNode): JevOptions? {
            val battle = scene.path("battle")
            if (!scene.path("current").isNull || battle.path("next").textValue() != "npc") return null
            if (battle.path("ended").asBoolean(true) || battle.path("reaction").asBoolean(true)) return null
            val feet = battle.path("distance")
            require(feet.isInt && feet.intValue() in 0..10000)
            val legal = battle.path("legal")
            require(legal.isArray)
            val options = legal.mapNotNull { option(it.textValue()) }
            if (!distanceMatches(battle, options)) return null
            val moves = options.map { it.maneuver }.distinct().sortedBy { it.ordinal }
            return if (moves.size > 1) JevOptions(feet.intValue(), moves) else null
        }

        // The public scalar is distance to the nearest foe with positive HP, not an arbitrary target.
        private fun distanceMatches(battle: JsonNode, options: List<JevMove>): Boolean {
            if (options.none { it.movement }) return true
            val targets = options.mapNotNull { it.target }.distinct()
            val members = battle.path("members")
            if (targets.isEmpty()) return members.isMissingNode // untargeted duel
            val onlyTarget = targets.singleOrNull() ?: return false
            if (!members.isArray || options.any { it.movement && it.target == null }) return false
            val players = members.filter { target.matches(it.path("id").asText()) }
            require(players.all { it.path("down").isBoolean })
            return players.singleOrNull { !it["down"].booleanValue() }?.get("id")?.asText() == onlyTarget
        }

        private fun option(key: String): JevMove? {
            // Group movement can also be relative to an ally, which is outside these questions.
            if (':' in key && !target.matches(key.substringAfter(':'))) return null
            val maneuver = Maneuver.entries.find { it.name == key.substringBefore(':') } ?: return null
            return JevMove(maneuver, key.substringAfter(':', "").ifEmpty { null })
        }
    }
}
