package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import com.fasterxml.jackson.databind.node.ObjectNode

@JvmRecord
internal data class WorldDraft(val group: Company, val world: Setting)

internal fun campaignDraft(
    group: Company,
    director: StoryPort,
    editing: CampaignSessionV2? = null,
    audit: DraftAudit = DraftAudit.NONE,
): CampaignSessionV2 {
    val context = trialJson.valueToTree<ObjectNode>(group).put("sceneResidents", true)
    if (editing != null) {
        require(editing.base.phase == CampaignPhase.DRAFT)
        context.set<ObjectNode>(
            "editingDraft",
            trialJson.valueToTree(
                mapOf(
                    "group" to editing.base.story.group,
                    "world" to editing.base.story.world,
                    "people" to editing.residents.publicPeople(editing.base.story.world),
                ),
            ),
        )
    }
    return ArchitectGeneration(director, audit).propose(group, context)
}

internal fun revise(state: CampaignSessionV2, cmd: CampaignCommand, director: StoryPort, audit: DraftAudit): CampaignSessionV2 {
    val base = state.base
    val cast = state.residents
    if (cmd.verb == CampaignVerb.EDIT) return editDraft(state, cmd, director, audit)
    require(base.phase == CampaignPhase.DRAFT)
    cmd.fields()
    return when (cmd.verb) {
        CampaignVerb.REJECT -> state.copy(
            base = base.copy(phase = CampaignPhase.REJECTED, previous = emptyList()),
            residents = SceneResidents(),
        )
        CampaignVerb.ACCEPT -> state.copy(
            base = base.copy(phase = CampaignPhase.PLAY, previous = emptyList()),
            residents = cast.copy(previous = emptyList()),
        )
        CampaignVerb.UNDO -> {
            val last = requireNotNull(base.previous.lastOrNull())
            state.copy(
                base = base.copy(story = Evening(last.group, last.world, emptyList()), previous = base.previous.dropLast(1)),
                residents = SceneResidents(cast.previous.last(), cast.previous.dropLast(1)),
            )
        }
        else -> throw IllegalArgumentException()
    }
}

private fun editDraft(state: CampaignSessionV2, cmd: CampaignCommand, director: StoryPort, audit: DraftAudit): CampaignSessionV2 {
    val base = state.base
    val cast = state.residents
    val group = base.story.group
    cmd.fields("premise")
    val prior = state.takeIf { base.phase == CampaignPhase.DRAFT }
    val edited = campaignDraft(group.copy(premise = cmd.text("premise")), director, prior, audit)
    if (base.phase != CampaignPhase.DRAFT) return edited
    return edited.copy(
        base = edited.base.copy(previous = base.previous + WorldDraft(group, base.story.world)),
        residents = edited.residents.copy(previous = cast.previous + listOf(cast.neighbours)),
    )
}
