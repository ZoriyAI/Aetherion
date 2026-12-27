package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.DicePort

/** Positions refer to canonical exchanges. They never cross the model or phone boundary. */
@JvmRecord
internal data class CampaignGrowth(
    val pending: List<Int> = emptyList(),
    val evidence: Int? = null,
    val gains: Map<String, LevelGain> = emptyMap(),
    val prior: Set<String> = emptySet(),
) {
    fun validate(game: CampaignSessionV2) {
        require(game.base.phase == CampaignPhase.PLAY || game.base.phase == CampaignPhase.HANDOFF)
        require(pending == pending.distinct().sorted() && (evidence == null || pending.isEmpty()))
        require(gains.isEmpty() || evidence != null)
        require(game.actors.keys.containsAll(gains.keys))
        require(gains.keys.containsAll(prior) && game.encounterSeats().containsAll(prior))
        validatePublicPositions(game)
    }

    private fun validatePublicPositions(game: CampaignSessionV2) {
        val hidden = game.privateStoryPositions()
        for (position in pending + listOfNotNull(evidence)) {
            require(position in game.base.story.history.indices)
            val entry = game.base.story.history[position]
            require(position !in hidden && entry.hero.kind == MoveKind.FREE && entry.gm.kind == NarrationKind.SCENE)
        }
    }

    fun afterEncounterChange() = if (prior.isEmpty()) this else copy(prior = emptySet())

    fun apply(game: CampaignSessionV2, sheet: CharacterSheet, gain: LevelGain): CampaignSessionV2 {
        val seat = game.base.active
        require(evidence != null && seat !in gains)
        val freeze = if (seat in game.encounterSeats()) prior + seat else prior
        val next = copy(gains = gains + (seat to gain), prior = freeze)
        return game.copy(growth = next, actors = game.actors + (seat to gain.apply(sheet, game.actor())))
    }

    fun review(game: CampaignSessionV2, director: StoryPort): CampaignGrowth {
        require(evidence == null && pending.isNotEmpty())
        val window = pending.take(8)
        val events = window.mapIndexed { index, position ->
            val public = game.base.story.history[position].gm
            mapOf("id" to index + 1, "reply" to public.reply, "development" to public.development)
        }
        val raw = director.propose(StoryRole.ADVANCEMENT, trialJson.writeValueAsString(mapOf("events" to events)))
        val selected = modelOutput {
            require(raw.length in 2..256)
            val result = trialJson.readTree(raw)
            require(result.isObject && result.size() == 1)
            val value = result.path("event")
            require(value.isIntegralNumber && value.canConvertToInt() && value.intValue() in 0..window.size)
            value.intValue()
        }
        if (selected == 0) return copy(pending = pending.drop(window.size))
        return copy(pending = emptyList(), evidence = window[selected - 1])
    }
}

private fun CampaignSessionV2.encounterSeats(): Set<String> = party?.challenge?.heroes?.map { it.initial.hero }?.toSet()
    ?: setOfNotNull(battle?.initial?.hero)

private enum class GrowthMode { WAIT, LOCKED, REVIEW, CHOOSE, EARNED }

private fun CampaignSessionV2.growthMode(free: Boolean): GrowthMode = when {
    base.active in growth?.gains.orEmpty() -> GrowthMode.EARNED
    !free || actor().currentHp == 0 -> GrowthMode.LOCKED
    growth?.evidence != null -> GrowthMode.CHOOSE
    !growth?.pending.isNullOrEmpty() -> GrowthMode.REVIEW
    else -> GrowthMode.WAIT
}

internal fun CampaignSessionV2.growthView(engine: CampaignBattle, free: Boolean): Map<String, Any?> {
    if (base.active !in actors) return emptyMap()
    val sheet = sheet(engine.armorTable)
    val gain = growth?.gains?.get(base.active)
    val reason = growth?.evidence?.let { base.story.history[it].gm.development }
    val view = mapOf(
        "level" to sheet.level.value,
        "mode" to growthMode(free).name,
        "die" to sheet.hitDie.value,
        "modifier" to sheet.abilityModifier(CheckAbility.CON),
        "fixedGain" to LevelGain.fixedGain(sheet),
        "evidence" to reason,
        "face" to gain?.face,
        "gain" to gain?.gain,
    )
    return mapOf("growth" to view)
}

internal fun CampaignSessionV2.prepareGrowth(
    cmd: CampaignCommand,
    engine: CampaignBattle,
    director: StoryPort,
    dice: DicePort,
): () -> CampaignSessionV2 {
    cmd.fields("decision")
    require(cmd.seat in actors && base.phase == CampaignPhase.PLAY && finale == null)
    val ledger = requireNotNull(growth)
    val decision = cmd.text("decision")
    val mode = growthMode(freeForDecision(engine))
    if (decision == "REVIEW") {
        require(mode == GrowthMode.REVIEW)
        val next = ledger.review(this, director)
        return { copy(growth = next) }
    }
    require(mode == GrowthMode.CHOOSE && decision in setOf("FIXED", "ROLL"))
    val sheet = sheet(engine.armorTable)
    return { ledger.apply(this, sheet, LevelGain.award(sheet, decision == "ROLL", dice)) }
}
