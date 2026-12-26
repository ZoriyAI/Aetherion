package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Skill

@JvmRecord
internal data class CampaignCheck(val skill: Skill, val ability: CheckAbility, val dc: Int, val onSuccess: String, val onFailure: String) {
    init {
        require(dc in 5..30 && onSuccess.trim() != onFailure.trim())
        listOf(onSuccess, onFailure).forEach { it.publicLine(240) }
    }

    companion object {
        fun propose(director: StoryPort, context: String): CampaignCheck? {
            val raw = director.propose(StoryRole.CHECK, context)
            if (raw.length !in 2..4096) return null
            val tree = try {
                trialJson.readTree(raw)
            } catch (_: com.fasterxml.jackson.core.JsonProcessingException) {
                return null
            }
            if (!tree.isObject || tree.size() != 5 || !tree.all { it.isTextual }) return null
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

internal fun CampaignSessionV1.roll(
    catalog: SqliteCatalogAdapter,
    dice: DicePort,
    actor: ActorRuntimeState,
    sheet: CharacterSheet,
): CampaignSessionV1 {
    val action = requireNotNull(pending)
    val proposal = requireNotNull(plan)
    val test = sheet.rollCheck(proposal.skill, proposal.ability, proposal.dc, dice, catalog, actor)
    val outcome = if (test.success) proposal.onSuccess else proposal.onFailure
    val result = CampaignRoll(test.roll, test.dice, test.total, proposal.dc, test.success, outcome)
    val resolved = Narration(NarrationKind.SCENE, outcome, "${proposal.skill} · ${test.total} / ${proposal.dc}")
    val history = story.history + Exchange(action, resolved)
    return copy(story = story.copy(history = history), pending = null, plan = null, lastRoll = result, answer = resolved)
}
