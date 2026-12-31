package ai.aetherion.server

import ai.aetherion.domain.Feet
import ai.aetherion.rules.Condition
import ai.aetherion.rules.TravelPace

internal const val FIRST_PLACE = "place:opening"

/** Architect distance granularity in feet; speed belongs exclusively to [TravelPace]. */
internal const val DISTANCE_STEP_FEET = 300
internal val districtKey = Regex("place:[a-f0-9]{32}")

/** The active scene lives in Evening and SceneResidents. Only places left behind are stored here. */
@JvmRecord
internal data class District(val place: String, val person: String, val need: String, val opening: String, val people: SceneResidents) {
    fun setting(world: Setting) = world.copy(place = place, person = person, need = need, opening = opening)

    fun resident(key: ResidentKey): String = if (key == ResidentKey.OPENING) person else people.neighbours[key.ordinal - 1].person
}

/** Undirected adjacent-place edge measured on the Architect grid, independent of the party's pace. */
@JvmRecord
internal data class Footpath(val from: String, val to: String, val feet: Int) {
    init {
        require(from != to && feet in DISTANCE_STEP_FEET..3000 && feet % DISTANCE_STEP_FEET == 0)
    }

    fun other(id: String): String? = when (id) {
        from -> to
        to -> from
        else -> null
    }
}

/** Immutable route and explicit [TravelPace] offered to every seat; only the agreement prefix may change. */
@JvmRecord
internal data class WalkChoice(
    val request: HeroLine,
    val destination: String,
    val path: Footpath,
    val draft: District?,
    val agreed: List<String>,
    val pace: TravelPace,
) {
    /** Delegate duration in seconds to the SRD 5.2.1 rule owner, never the distance grid. */
    fun durationSeconds(): Int = pace.durationSeconds(Feet(path.feet))
}

@JvmRecord
internal data class DirectAid(val operation: String, val revision: Long, val position: Int, val place: String, val recipient: ResidentKey)

/** Place memory and explicit unspent subminute travel time; [secondsCarry] changes only on unanimous arrival. */
@JvmRecord
internal data class CampaignJourney(
    val current: String = FIRST_PLACE,
    val away: Map<String, District> = emptyMap(),
    val paths: List<Footpath> = emptyList(),
    val walk: WalkChoice? = null,
    val helping: ResidentKey? = null,
    val deeds: List<DirectAid> = emptyList(),
    val shops: Map<String, String> = emptyMap(),
    val secondsCarry: Int = 0,
) {
    init {
        require(secondsCarry in setOf(0, 15, 30, 45))
    }

    fun awaitingDecision() = walk != null || helping != null

    fun exits() = paths.mapNotNull { it.other(current) }.associateWith { away.getValue(it).place }

    fun siteFor(sale: Purchase) = shops[sale.instanceId] ?: FIRST_PLACE

    fun recordShop(item: String) = if (current == FIRST_PLACE) this else copy(shops = shops + (item to current))

    fun validate(game: CampaignSessionV2, maximum: Int) {
        val known = mutableSetOf(FIRST_PLACE)
        paths.forEach { require(it.from in known && districtKey.matches(it.to) && known.add(it.to)) }
        require(current !in away && away.keys + current == known)
        away.values.forEach {
            require(it.people.pending == null)
            it.people.validate(game.base.copy(story = game.base.story.copy(world = it.setting(game.base.story.world))), maximum)
        }
        validateShops(game, known)
        validateVisits(game)
        walk?.let { game.validateWalk(it) }
        helping?.let { require(it in game.residents.available()) }
    }

    private fun validateShops(game: CampaignSessionV2, known: Set<String>) {
        shops.forEach { (id, place) ->
            require(place != FIRST_PLACE && place in known && game.market?.purchases.orEmpty().any { it.instanceId == id })
        }
    }

    private fun validateVisits(game: CampaignSessionV2) {
        val history = game.base.story.history
        require(deeds.distinctBy { it.operation }.size == deeds.size)
        deeds.forEach {
            require(it.revision in 1..game.base.revision && game.base.receipts[it.revision.toInt() - 1] == it.operation)
            require(it.position in history.indices && history[it.position].hero.kind == MoveKind.FREE)
            require(it.recipient in game.district(it.place).people.keys())
        }
    }
}

internal fun CampaignSessionV2.here() = journey?.current ?: FIRST_PLACE

internal fun CampaignSessionV2.district(id: String = here()): District {
    if (id != here()) return requireNotNull(journey?.away?.get(id))
    val world = base.story.world
    return District(world.place, world.person, world.need, world.opening, residents.copy(pending = null))
}

internal fun residentId(place: String, person: ResidentKey) =
    if (place == FIRST_PLACE) person.instance else person.instance + ":" + place.removePrefix("place:")

internal fun CampaignSessionV2.canTravelTogether() = actors.size == base.story.group.heroes.size &&
    actors.values.all { actor ->
        actor.canHandleGear() && actor.conditions.none { it in setOf(Condition.GRAPPLED, Condition.RESTRAINED, Condition.PRONE) }
    }

internal fun CampaignSessionV2.walkOrder(starter: String) =
    listOf(starter) + base.story.group.heroes.map { it.seat }.filter { it != starter }

internal fun CampaignSessionV2.decideJourney(cmd: CampaignCommand) = if (activity == ActivityKind.WALK) decideWalk(cmd) else decideAid(cmd)

internal fun CampaignSessionV2.validateWalk(choice: WalkChoice) {
    val road = requireNotNull(journey)
    val order = walkOrder(choice.request.seat)
    require(choice.request.seat in actors && choice.agreed.size < order.size)
    require(base.pending == choice.request.takeIf { choice.agreed.isEmpty() })
    require(choice.agreed == order.take(choice.agreed.size) && order.getOrNull(choice.agreed.size) == base.active)
    require(canTravelTogether() && choice.request.kind == MoveKind.FREE)
    require(choice.path.other(road.current) == choice.destination)
    if (choice.draft == null) {
        require(choice.path in road.paths && choice.destination in road.away)
    } else {
        require(choice.path.to == choice.destination && districtKey.matches(choice.destination) && choice.destination !in road.away)
        require(choice.draft.people.memories.isEmpty() && choice.draft.people.pending == null)
        require(choice.draft.people.previous.isEmpty())
        choice.draft.people.roles?.validate(choice.draft.people)
        SceneResidents.distinct(choice.draft.people.neighbours, choice.draft.setting(base.story.world))
    }
}

internal fun CampaignSessionV2.sellerSite(sale: Purchase) = journey?.siteFor(sale) ?: FIRST_PLACE

internal fun CampaignSessionV2.sellerId(sale: Purchase) = residentId(sellerSite(sale), sale.quote.seller)
