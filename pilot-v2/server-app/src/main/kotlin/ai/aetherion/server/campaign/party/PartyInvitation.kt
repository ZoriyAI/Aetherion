package ai.aetherion.server

import ai.aetherion.domain.ActorId

/** Gather explicit choices before initiative. The GM cannot join, equip or spend for an absent player. */
internal class PartyInvitation(private val game: CampaignSessionV2) {
    private val base = game.base
    private val world = base.story.world
    private val residents = game.residents
    private val primary = requireNotNull(residents.pending)
    private val excluded = residents.excluded(world, requireNotNull(base.pending).words)
    private val optional = residents.available().filter { it != primary && it !in excluded && !residents.ambiguous(world, it) }
    private val invitees = base.story.group.heroes.map { it.seat }.filter { it != base.active && (game.actors[it]?.currentHp ?: 0) > 0 }

    fun fields(): Map<String, Any> {
        if (optional.isEmpty() && invitees.isEmpty()) return emptyMap()
        val options = optional.map { mapOf("id" to it.instance, "name" to residents.person(it, world)) }
        return mapOf("group" to mapOf("primary" to primary.instance, "options" to options, "invitees" to invitees))
    }

    fun open(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
        cmd.fields("speed", "opponents")
        require(cmd.verb == CampaignVerb.CONFIRM && game.activity == ActivityKind.DUEL)
        require(primary !in excluded && !residents.ambiguous(world, primary))
        val nodes = cmd.input.path("opponents")
        require(nodes.isArray && nodes.size() in 1..3 && nodes.first().textValue() == primary.instance)
        val opponents =
            listOf(primary) + nodes.drop(1).map { node -> requireNotNull(optional.singleOrNull { it.instance == node.textValue() }) }
        require(invitees.isNotEmpty() || opponents.size > 1)
        val challenge = PartyChallenge(listOf(PartyHero(game.actor(), cmd.walkingSpeed(game))), opponents)
        val names = opponents.joinToString(", ") { residents.person(it, world) }
        val next = game.record(requireNotNull(base.pending), "Вызов брошен.", "Противники — $names.")
        val ready = game.copy(base = next, activity = null, residents = residents.copy(pending = null))
        return ready.inviteOrBegin(challenge, invitees, engine)
    }
}

internal fun CampaignCommand.walkingSpeed(): Int {
    val value = input.path("speed")
    require(value.isInt && value.intValue() in setOf(30, 35))
    return value.intValue()
}

internal fun CampaignSessionV2.answerInvitation(cmd: CampaignCommand, engine: CampaignBattle): CampaignSessionV2 {
    val call = requireNotNull(rally)
    require(cmd.verb == CampaignVerb.CONFIRM && cmd.seat == call.waiting.first() && cmd.input.path("join").isBoolean)
    val challenge = if (cmd.input.path("join").booleanValue()) {
        cmd.fields("join", "speed")
        call.challenge.copy(heroes = call.challenge.heroes + PartyHero(actor(), cmd.walkingSpeed(this)))
    } else {
        cmd.fields("join")
        call.challenge
    }
    return inviteOrBegin(challenge, call.waiting.drop(1), engine)
}

private fun CampaignSessionV2.inviteOrBegin(challenge: PartyChallenge, waiting: List<String>, engine: CampaignBattle): CampaignSessionV2 {
    if (waiting.isNotEmpty()) {
        return copy(base = base.transferTo(waiting.first()), rally = PartyRally(challenge, waiting))
    }
    val result = engine.group.start(this, challenge)
    return withParty(result)
}

internal fun CampaignSessionV1.transferTo(seat: String): CampaignSessionV1 = copy(
    active = seat,
    phase = if (seat == active) CampaignPhase.PLAY else CampaignPhase.HANDOFF,
    answer = null,
    lastRoll = null,
)

/**
 * Selects only the entry point of a new duel; existing journals choose their original replay adapter.
 * Mastery, prepared spell choices and an available received Bardic die require [PartyField]'s decision lifecycle.
 * [ai.aetherion.rules.BardicDie.availableTo] owns recipient and expiration checks in world seconds.
 * Plain duels retain their current commands and projection until broader route parity is verified (ADR-0152).
 */
internal enum class DuelRulesRoute {
    DUEL,
    SHARED_FIELD,
    ;

    companion object {
        /** Never pays, rolls or changes a save; [CampaignPlay] consumes the route at confirmation only. */
        fun select(game: CampaignSessionV2): DuelRulesRoute {
            val actor = ActorId(game.base.active)
            if (actor.raw in game.training || actor.raw in game.spells) return SHARED_FIELD
            val received = game.bardicDice[actor.raw] ?: return DUEL
            val now = Math.multiplyExact(game.minute, 60L)
            return if (received.die(actor.raw).availableTo(actor, now)) SHARED_FIELD else DUEL
        }
    }
}

/**
 * Starts one hero in the existing shared field selected by [DuelRulesRoute], preserving its own party journal.
 * [PartyBattle.start] records the current Bardic grants and clock before initiative; no solo journal is converted.
 */
internal fun CampaignSessionV2.trainedDuel(engine: CampaignBattle, key: ResidentKey, speed: Int): CampaignSessionV2 {
    val challenge = PartyChallenge(listOf(PartyHero(actor(), speed)), listOf(key))
    val target = residents.person(key, base.story.world)
    val next = record(requireNotNull(base.pending), "Началась схватка.", "Противник — " + target.take(120) + ".")
    val ready = copy(base = next, activity = null, residents = residents.copy(pending = null))
    return ready.withParty(engine.group.start(ready, challenge))
}
