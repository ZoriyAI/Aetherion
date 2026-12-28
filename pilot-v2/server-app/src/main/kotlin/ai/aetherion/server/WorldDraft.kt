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
    val context = trialJson.valueToTree<ObjectNode>(group.architectGroup()).put("sceneResidents", true).put("placeMemory", true)
    if (editing != null) {
        require(editing.base.phase == CampaignPhase.DRAFT)
        context.set<ObjectNode>(
            "editingDraft",
            trialJson.valueToTree(
                mapOf(
                    "group" to editing.base.story.group.copy(worldTerms = null),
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
            placeHistory = null,
        )
        CampaignVerb.ACCEPT -> state.copy(
            base = base.copy(phase = CampaignPhase.PLAY, previous = emptyList()),
            residents = cast.copy(previous = emptyList()),
            placeHistory = state.placeHistory?.let { it.establish(FIRST_PLACE, 0, it.draft, cmd) },
        )
        CampaignVerb.UNDO -> {
            val last = requireNotNull(base.previous.lastOrNull())
            state.copy(
                base = base.copy(story = Evening(last.group, last.world, emptyList()), previous = base.previous.dropLast(1)),
                residents = SceneResidents(cast.previous.last(), cast.previous.dropLast(1)),
                placeHistory = state.placeHistory?.let { it.copy(draft = it.previous.last(), previous = it.previous.dropLast(1)) },
            )
        }
        else -> throw IllegalArgumentException()
    }
}

private fun editDraft(state: CampaignSessionV2, cmd: CampaignCommand, director: StoryPort, audit: DraftAudit): CampaignSessionV2 {
    val base = state.base
    val cast = state.residents
    val group = base.story.group
    require(base.phase == CampaignPhase.DRAFT || base.phase == CampaignPhase.REJECTED)
    val nextGroup = editedCompany(group, cmd)
    val prior = state.takeIf { base.phase == CampaignPhase.DRAFT }
    val edited = campaignDraft(nextGroup, director, prior, audit)
    if (base.phase != CampaignPhase.DRAFT) return edited
    return edited.copy(
        base = edited.base.copy(previous = base.previous + WorldDraft(group, base.story.world)),
        residents = edited.residents.copy(previous = cast.previous + listOf(cast.neighbours)),
        placeHistory = if (state.placeHistory == null && edited.placeHistory == null) {
            null
        } else {
            val old = state.placeHistory?.previous ?: List(base.previous.size) { null }
            PlaceHistory(edited.placeHistory?.draft, old + state.placeHistory?.draft)
        },
    )
}

/** Both draft states precede play. A rejected world's people and situation never seed the next draft. */
private fun editedCompany(group: Company, cmd: CampaignCommand): Company {
    val names = listOf("premise") + listOf("heroes", "worldTerms").filter { cmd.input.has(it) }
    cmd.fields(*names.toTypedArray())
    val terms = if (cmd.input.has("worldTerms")) readWorldTerms(cmd.input.get("worldTerms")) else group.worldTerms
    val next = group.copy(premise = cmd.text("premise"), worldTerms = terms)
    if (!cmd.input.has("heroes")) return next
    val heroes = cmd.input.path("heroes")
    require(heroes.isArray && heroes.size() == group.heroes.size)
    val revised = heroes.map { node ->
        require(node.isObject && node.fieldNames().asSequence().toSet() == setOf("seat", "character", "basis", "skin"))
        val seat = requireNotNull(node.path("seat").textValue())
        val character = requireNotNull(node.path("character").textValue())
        val basis = ClassBasis.valueOf(requireNotNull(node.path("basis").textValue()))
        val skin = node.path("skin")
        require(skin.isNull || skin.isTextual)
        TrialHero(seat, character, basis, skin.textValue())
    }
    require(revised.map { it.seat } == group.heroes.map { it.seat })
    return next.copy(heroes = revised)
}
