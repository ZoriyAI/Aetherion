package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode

@JvmRecord
internal data class WorldDraft(val group: Company, val world: Setting)

internal fun campaignDraft(group: Company, director: StoryPort, editing: CampaignSessionV2? = null): CampaignSessionV2 {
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
    val raw = director.propose(StoryRole.ARCHITECT, context.toString())
    return modelOutput {
        require(raw.length in 2..8192)
        val node = trialJson.readTree(raw)
        require(node is ObjectNode && node.all { it.isTextual })
        val people = if (node.has("secondPerson")) {
            listOfNotNull(neighbour(node, "second"), neighbour(node, "third"))
        } else {
            emptyList()
        }
        val world = trialJson.treeToValue(node, Setting::class.java)
        SceneResidents.distinct(people, world)
        val base = CampaignSessionV1.initial(group, world)
        CampaignSessionV2(base, emptyMap(), 0, null, null, null, residents = SceneResidents(people))
    }
}

private fun neighbour(node: ObjectNode, key: String): Neighbour? {
    val person = requireNotNull(node.remove(key + "Person")?.textValue())
    val need = requireNotNull(node.remove(key + "Need")?.textValue())
    return if (person.isEmpty() && need.isEmpty()) null else Neighbour(person, need)
}

internal fun revise(state: CampaignSessionV2, cmd: CampaignCommand, director: StoryPort): CampaignSessionV2 {
    val base = state.base
    val cast = state.residents
    val group = base.story.group
    if (cmd.verb == CampaignVerb.EDIT) {
        cmd.fields("premise")
        val edited = campaignDraft(group.copy(premise = cmd.text("premise")), director, state.takeIf { base.phase == CampaignPhase.DRAFT })
        if (base.phase != CampaignPhase.DRAFT) return edited
        return edited.copy(
            base = edited.base.copy(previous = base.previous + WorldDraft(group, base.story.world)),
            residents = edited.residents.copy(previous = cast.previous + listOf(cast.neighbours)),
        )
    }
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
