package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import com.fasterxml.jackson.databind.node.ObjectNode
import java.util.UUID

@JvmRecord
internal data class WorldDraft(val group: Company, val world: Setting)

/**
 * Builds one Architect proposal from this table's premise. Fresh variation belongs only to this
 * generation call; [ArchitectGeneration] retains it on correction. Editing carries the existing
 * draft facts instead. Neither path reads another campaign, and the parser persists only world facts.
 */
internal fun campaignDraft(
    group: Company,
    director: StoryPort,
    editing: CampaignSessionV2? = null,
    audit: DraftAudit = DraftAudit.NONE,
): CampaignSessionV2 {
    val context = trialJson.valueToTree<ObjectNode>(group.architectGroup()).put("sceneResidents", true).put("placeMemory", true)
        .put("residentRoles", true)
    if (editing == null) context.set<ObjectNode>("openingVariation", openingVariation())
    if (editing != null) {
        require(editing.base.phase == CampaignPhase.DRAFT)
        context.set<ObjectNode>(
            "editingDraft",
            trialJson.valueToTree(
                mapOf(
                    "group" to trialJson.valueToTree<ObjectNode>(editing.base.story.group).also { it.remove("worldTerms") },
                    "world" to editing.base.story.world,
                    "people" to editing.residents.publicPeople(editing.base.story.world),
                ),
            ),
        )
    }
    return ArchitectGeneration(director, audit).propose(group, context)
}

/**
 * Independent creative emphasis, never a plot table or an identity shared with another world.
 * The nonce and shuffled causal axes are transient input to the Architect, not campaign facts,
 * mechanical randomness, an output schema extension or a promise of semantic uniqueness.
 */
private fun openingVariation(): ObjectNode = trialJson.createObjectNode().put("nonce", UUID.randomUUID().toString()).also { variation ->
    // A lens on ordinary life, never an encounter list. Explicit player details take precedence.
    val activities = listOf("making", "learning", "sharing", "remembering", "caring", "exchanging", "celebrating", "exploring")
    val perspectives = listOf("overlooked", "shared", "changing", "newly possible", "disputed", "rarely seen", "newly accessible")
    variation.put("perspective", perspectives.random() + " ways of " + activities.random())
    val focus = variation.putArray("focus")
    listOf("history", "socialTies", "needs", "place", "conflict", "agency").shuffled().forEach(focus::add)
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
            residents = cast.copy(previous = emptyList(), roles = ResidentRoles.of(cast.roles?.current.orEmpty())),
            placeHistory = state.placeHistory?.let { it.establish(FIRST_PLACE, 0, it.draft, cmd) },
        )
        CampaignVerb.UNDO -> {
            val last = requireNotNull(base.previous.lastOrNull())
            state.copy(
                base = base.copy(story = Evening(last.group, last.world, emptyList()), previous = base.previous.dropLast(1)),
                residents = SceneResidents(cast.previous.last(), cast.previous.dropLast(1), roles = cast.roles?.undo()),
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
        residents = edited.residents.copy(
            previous = cast.previous + listOf(cast.neighbours),
            roles = ResidentRoles.revise(cast, edited.residents),
        ),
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
    val revised = if (cmd.input.has("heroes")) {
        val heroes = cmd.input.path("heroes")
        require(heroes.isArray && heroes.size() == group.heroes.size)
        heroes.map { trialJson.treeToValue(it, TrialHero::class.java) }.also {
            require(it.map { hero -> hero.seat } == group.heroes.map { hero -> hero.seat })
        }
    } else {
        group.heroes
    }
    // Validate the replacement setting and roster together, never against an intermediate old roster.
    return group.copy(premise = cmd.text("premise"), worldTerms = terms, heroes = revised)
}
