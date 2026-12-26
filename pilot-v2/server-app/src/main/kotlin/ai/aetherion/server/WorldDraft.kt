package ai.aetherion.server

import ai.aetherion.ai.StoryPort

@JvmRecord
internal data class WorldDraft(val group: Company, val world: Setting)

internal fun revise(state: CampaignSessionV1, cmd: CampaignCommand, director: StoryPort): CampaignSessionV1 {
    val group = state.story.group
    if (cmd.verb == CampaignVerb.EDIT) {
        cmd.fields("premise")
        val edited = CampaignSessionV1.draft(group.copy(premise = cmd.text("premise")), director)
        val prior = if (state.phase == CampaignPhase.DRAFT) state.previous + WorldDraft(group, state.story.world) else emptyList()
        return edited.copy(previous = prior)
    }
    require(state.phase == CampaignPhase.DRAFT)
    cmd.fields()
    return when (cmd.verb) {
        CampaignVerb.REJECT -> state.copy(phase = CampaignPhase.REJECTED, previous = emptyList())
        CampaignVerb.ACCEPT -> state.copy(phase = CampaignPhase.PLAY, previous = emptyList())
        CampaignVerb.UNDO -> {
            val last = requireNotNull(state.previous.lastOrNull())
            state.copy(story = Evening(last.group, last.world, emptyList()), previous = state.previous.dropLast(1))
        }
        else -> throw IllegalArgumentException()
    }
}
