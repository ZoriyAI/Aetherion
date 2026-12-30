package ai.aetherion.server

import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import java.math.BigDecimal

/**
 * [JevScenario] for NPC choices with multiple supported legal maneuvers and unambiguous distance facts.
 * [JevAdvisor] validates answers; this scenario supplies preferences while the GM and combat engine retain action authority.
 */
internal object JevTactics : JevScenario {
    override val role = StoryRole.TACTIC
    override val oncePerCommand = false

    override fun prepare(scene: ObjectNode): JevAssessment? {
        val options = JevOptions.from(scene) ?: return null
        return JevAssessment(options.batch()) { answers, advise ->
            val advice = options.advice(answers)
            if (advice.isEmpty() || !advise) {
                System.err.println("JEV_ADVICE abstained")
                null
            } else {
                System.err.println("JEV_ADVICE accepted")
                JevHint.Tactic(advice)
            }
        }
    }
}

/** Closed provider vocabulary; targets remain local, and descriptions expose the action or movement cost without promising safety. */
private enum class Maneuver(val meaning: String) {
    STRIKE("Make an unarmed attack against an adjacent foe"),
    APPROACH("Step toward a foe, without attacking yet"),
    RETREAT("Step away from a foe, with no guarantee of avoiding opportunity attacks"),
    DISENGAGE("Spend the action to prevent opportunity attacks during later movement this turn"),
    STAND("Stand up from prone"),
}

/** Parsed legal maneuver with its local target identity, used to verify what the public distance represents. */
private data class JevMove(val maneuver: Maneuver, val target: String?) {
    val movement get() = maneuver == Maneuver.APPROACH || maneuver == Maneuver.RETREAT
}

/** Independent pressure and safety predicates used to assess the same legal maneuvers. */
private enum class TacticalPurpose(val key: String, val predicate: String) {
    PRESSURE("pressure", "immediately attack or close distance to a foe"),
    SAFETY("safety", "prepare a protected withdrawal or safely increase distance from a foe"),
}

/** Binds one purpose and option index to both the outbound question and its exact local interpretation. */
private data class TacticalNoul(val purpose: TacticalPurpose, val maneuver: Maneuver, val index: Int) {
    val key = purpose.key + index

    fun wire() = mapOf(
        "type" to "noul",
        "instructions" to "Does option k$index ${purpose.predicate}?",
        "criteria" to mapOf("true" to "Clearly meets this purpose.", "false" to "Does not, uncertain, or needs another step first."),
    )
}

/**
 * Builds questions from admitted maneuvers and interprets supported scores through the same [TacticalNoul] bindings.
 * Admission rejects ambiguous movement targets rather than presenting misleading distance facts to the provider.
 */
private class JevOptions(private val feet: Int, private val moves: List<Maneuver>) {
    private val bindings = moves.flatMapIndexed { index, move ->
        TacticalPurpose.entries.map { TacticalNoul(it, move, index) }
    }
    private val questions = bindings.associate { it.key to it.wire() }

    /** Exposes only distance and closed maneuver descriptions, excluding local target identities. */
    fun batch(): Map<String, Any> {
        val options = moves.mapIndexed { i, move -> "k$i " + move.meaning }.joinToString(". ")
        val state = "The nearest foe is $feet feet away. Allowed alternatives: $options."
        return mapOf("state" to state, "questions" to questions)
    }

    /** Groups sufficiently supported maneuvers by purpose; empty support causes the scenario to abstain. */
    fun advice(answers: JsonNode): Map<String, Any> {
        val supported = bindings.filter { noulScore(answers.path(it.key)) >= supportThreshold }
        return buildMap {
            putAll(supported.groupBy({ it.purpose.key }, { it.maneuver.name }))
            if (isNotEmpty()) put("note", "Оценки давления и защиты. Учти цель жителя, можешь игнорировать. Выбери сам из battle.legal.")
        }
    }

    companion object {
        private val target = Regex("p[1-4]")
        private val supportThreshold = BigDecimal("0.70")

        /** Admits only an ongoing NPC decision outside a reaction, with multiple distinct supported maneuvers. */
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
