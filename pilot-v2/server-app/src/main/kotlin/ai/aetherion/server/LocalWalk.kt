package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import com.fasterxml.jackson.databind.node.ObjectNode

internal class LocalWalk(private val director: StoryPort, private val audit: DraftAudit) {
    fun propose(game: CampaignSessionV2, line: HeroLine, offer: ActivityOffer, operation: String): CampaignSessionV2 {
        val road = game.journey ?: CampaignJourney()
        require(game.canTravelTogether())
        val proposal = if (offer.kind == "WALK") generate(game, line) else null
        val choice = if (proposal == null) {
            val path = requireNotNull(road.paths.singleOrNull { it.other(road.current) == offer.reply })
            WalkChoice(line, offer.reply, path, null, emptyList())
        } else {
            val next = "place:$operation"
            WalkChoice(line, next, Footpath(road.current, next, proposal.feet), proposal.district, emptyList())
        }
        return game.copy(
            base = game.base.copy(answer = null, pending = line, lastRoll = null),
            activity = ActivityKind.WALK,
            journey = road.copy(walk = choice),
            placeHistory = (game.placeHistory ?: proposal?.past?.let { PlaceHistory() })?.copy(departingDraft = proposal?.past?.draft),
        )
    }

    private fun generate(game: CampaignSessionV2, line: HeroLine): DistrictProposal {
        val places = game.journey?.away.orEmpty().values + game.district()
        val group = game.base.story.group
        val context = trialJson.createObjectNode().put("localPassage", true).put("placeMemory", true)
            .put("residentRoles", true)
            .put("premise", group.premise).put("from", game.base.story.world.place).put("current", line.words)
        val names = places.map { it.place }
        val previous = places.flatMap { place -> place.people.keys().map { place.resident(it) } }
        game.includeHelp(context)
        CampaignInitiative.include(game, line, context)
        context.set<ObjectNode>("heroNames", trialJson.valueToTree(group.heroes.map { it.character }))
        context.set<ObjectNode>("knownPlaces", trialJson.valueToTree(names))
        context.set<ObjectNode>("formerResidents", trialJson.valueToTree(previous))
        return ArchitectGeneration(director, audit).validated(context) { raw ->
            val result = parseDistrict(group, game.base.story.world, raw)
            val destination = SceneResidents.normalizeName(result.district.place)
            if (names.any { destination.equals(SceneResidents.normalizeName(it), ignoreCase = true) }) {
                throw InvalidCampaignDraft("USE_KNOWN_PATH")
            }
            result
        }
    }
}

internal fun CampaignSessionV2.walkView(): Map<String, Any> {
    val choice = requireNotNull(journey?.walk)
    val arrival = choice.draft ?: district(choice.destination)
    return mapOf(
        "kind" to ActivityKind.WALK,
        "from" to base.story.world.place,
        "to" to arrival.place,
        "feet" to choice.path.feet,
        "minutes" to choice.path.feet / FEET_PER_MINUTE,
        "starter" to choice.request.seat,
        "returning" to (choice.draft == null),
    )
}

internal fun CampaignSessionV2.decideWalk(cmd: CampaignCommand): CampaignSessionV2 {
    val road = requireNotNull(journey)
    val choice = requireNotNull(road.walk)
    cmd.fields()
    require(cmd.verb == CampaignVerb.CONFIRM || cmd.verb == CampaignVerb.CANCEL)
    validateWalk(choice)
    val initiator = choice.request.seat
    val ready = base.copy(pending = null)
    if (cmd.verb == CampaignVerb.CANCEL) {
        val note = Narration(NarrationKind.ANSWER, "Группа осталась на месте. Время не изменилось.", "")
        return copy(
            base = ready.transferTo(initiator).copy(answer = note),
            activity = null,
            journey = road.copy(walk = null),
            placeHistory = placeHistory?.copy(departingDraft = null),
        )
    }
    val agreed = choice.agreed + cmd.seat
    val next = walkOrder(initiator).getOrNull(agreed.size)
    if (next != null) {
        return copy(base = ready.transferTo(next), journey = road.copy(walk = choice.copy(agreed = agreed)))
    }
    return arrive(road, choice)
}

private fun CampaignSessionV2.arrive(road: CampaignJourney, choice: WalkChoice): CampaignSessionV2 {
    val place = choice.draft ?: district(choice.destination)
    val minutes = choice.path.feet / FEET_PER_MINUTE
    val roads = if (choice.draft == null) road.paths else road.paths + choice.path
    val changes = (road.away - choice.destination) + (road.current to district())
    val visited = road.copy(current = choice.destination, away = changes, paths = roads, walk = null)
    val scene = place.setting(base.story.world)
    val description = if (choice.draft != null) place.opening else "Группа вернулась в знакомое место."
    val entry = record(choice.request, place.place.take(510).trimEnd('.') + ". Путь занял $minutes мин.", description)
    val resumed = entry.transferTo(choice.request.seat).copy(story = entry.story.copy(world = scene), answer = entry.answer)
    return copy(
        base = resumed,
        residents = place.people,
        journey = visited,
        minute = Math.addExact(minute, minutes.toLong()),
        activity = null,
        battle = null,
        party = null,
        tacticalPlan = null,
        replayGear = null,
        growth = growth?.afterEncounterChange(),
        aftercare = null,
    )
}
