package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.Skill
import com.fasterxml.jackson.databind.JsonNode
import java.lang.System.Logger.Level

@JvmRecord
internal data class CampaignCheck(val skill: Skill, val ability: CheckAbility, val dc: Int, val onSuccess: String, val onFailure: String) {
    init {
        require(dc in 5..30 && onSuccess.trim() != onFailure.trim())
        listOf(onSuccess, onFailure).forEach { it.publicLine(240) }
    }

    companion object {
        /** A rejected model proposal leaves adjudication unresolved; diagnostics never contain its text or change that outcome. */
        fun propose(
            director: StoryPort,
            context: String,
            down: DownedNarration? = null,
            report: (Level, String) -> Unit = { level, reason ->
                System.getLogger(CampaignCheck::class.java.name).log(
                    level,
                    "component=campaign_check stage=proposal reason=$reason",
                )
            },
        ): CampaignCheck? {
            fun diagnostic(level: Level, reason: String) {
                // Diagnostics are separate from gameplay: a broken sink cannot lose or accept a proposal.
                runCatching { report(level, reason) }
            }
            fun reject(reason: String): CampaignCheck? {
                diagnostic(Level.WARNING, reason)
                return null
            }
            val raw = director.propose(StoryRole.CHECK, context)
            if (raw.length !in 2..4096) return reject("PROPOSAL_LENGTH_OUTCOME_UNRESOLVED")
            val tree = try {
                trialJson.readTree(raw)
            } catch (_: com.fasterxml.jackson.core.JsonProcessingException) {
                return reject("PROPOSAL_JSON_OUTCOME_UNRESOLVED")
            }
            if (tree == null || !validFields(tree)) return reject("PROPOSAL_SHAPE_OUTCOME_UNRESOLVED")
            if (noCheck(tree)) {
                diagnostic(Level.INFO, "PROPOSAL_NONE_OUTCOME_UNRESOLVED")
                return null
            }
            return reviewedPlan(tree, down, ::diagnostic)
        }

        /** Check both branches before committing a plan. Rolling must not be the first time a conflict appears. */
        private fun reviewedPlan(tree: JsonNode, down: DownedNarration?, diagnostic: (Level, String) -> Unit): CampaignCheck? {
            val plan = decode(tree)
            val reason = when {
                plan == null -> "PROPOSAL_VALUES_OUTCOME_UNRESOLVED"
                down != null && (down.contradicts(plan.onSuccess) || down.contradicts(plan.onFailure)) -> "RESIDENT_DOWN_OUTCOME_UNRESOLVED"
                else -> {
                    diagnostic(Level.INFO, "PROPOSAL_ACCEPTED_OUTCOME_PLANNED")
                    return plan
                }
            }
            diagnostic(Level.WARNING, reason)
            return null
        }

        private val fields = setOf("skill", "ability", "dc", "onSuccess", "onFailure")

        private fun validFields(tree: JsonNode) =
            tree.isObject && tree.fieldNames().asSequence().toSet() == fields && tree.all { it.isTextual }

        private fun noCheck(tree: JsonNode) =
            tree.path("skill").textValue() == "NONE" && fields.all { it == "skill" || tree.path(it).textValue().isEmpty() }

        private fun decode(tree: JsonNode): CampaignCheck? {
            fun field(key: String) = requireNotNull(tree.path(key).textValue())
            return try {
                CampaignCheck(
                    Skill.valueOf(field("skill")),
                    CheckAbility.valueOf(field("ability")),
                    field("dc").toInt().also { require(it.toString() == field("dc")) },
                    field("onSuccess"),
                    field("onFailure"),
                )
            } catch (_: IllegalArgumentException) {
                null
            }
        }
    }
}

@JvmRecord
internal data class CampaignRoll(val roll: Int, val dice: List<Int>, val total: Int, val dc: Int, val success: Boolean, val outcome: String)

internal fun CampaignSessionV1.resolveCheck(test: CharacterCheckResult): CampaignSessionV1 {
    val action = requireNotNull(pending)
    val proposal = requireNotNull(plan)
    require(test.success == (test.total >= proposal.dc))
    val outcome = if (test.success) proposal.onSuccess else proposal.onFailure
    val result = CampaignRoll(test.roll, test.dice, test.total, proposal.dc, test.success, outcome)
    val resolved = Narration(NarrationKind.SCENE, outcome, "${proposal.skill} · ${test.total} / ${proposal.dc}")
    val history = story.history + Exchange(action, resolved)
    return copy(story = story.copy(history = history), pending = null, plan = null, lastRoll = result, answer = resolved)
}
