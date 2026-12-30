package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.domain.modifier
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Skill
import com.fasterxml.jackson.annotation.JsonInclude

/**
 * Campaign-owned achievement evidence and per-seat [LevelGain] receipts; a shared milestone does not force simultaneous growth.
 * Positions index canonical history and never cross the model or phone boundary. [MilestoneWindow] isolates the later award.
 * [prior] and [priorSkills] preserve the sheets used by existing encounters so replay cannot acquire later abilities.
 */
@JvmRecord
internal data class CampaignGrowth(
    val pending: List<Int> = emptyList(),
    val evidence: Int? = null,
    val gains: Map<String, LevelGain> = emptyMap(),
    val prior: Set<String> = emptySet(),
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val priorSkills: Map<String, LevelGain>? = null,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val thirdWindow: MilestoneWindow? = null,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val fourthWindow: MilestoneWindow? = null,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val fifthWindow: MilestoneWindow? = null,
) {
    fun validate(game: CampaignSessionV2) {
        require(game.base.phase == CampaignPhase.PLAY || game.base.phase == CampaignPhase.HANDOFF)
        require(pending == pending.distinct().sorted() && (evidence == null || pending.isEmpty()))
        require(gains.isEmpty() || evidence != null)
        require(game.actors.keys.containsAll(gains.keys))
        require(gains.values.none { it.third != null } || thirdWindow?.evidence != null)
        thirdWindow?.validate(requireNotNull(evidence))
        require(gains.values.none { it.fourth != null } || fourthWindow?.evidence != null)
        fourthWindow?.validate(requireNotNull(thirdWindow?.evidence))
        require(gains.values.none { it.fifth != null } || fifthWindow?.evidence != null)
        fifthWindow?.validate(requireNotNull(fourthWindow?.evidence))
        require(gains.keys.containsAll(prior) && game.encounterSeats().containsAll(prior))
        validatePriorSkills(game)
        validatePublicPositions(game)
    }

    private fun validatePriorSkills(game: CampaignSessionV2) {
        priorSkills?.forEach { (seat, old) ->
            val current = requireNotNull(gains[seat])
            require(seat in game.encounterSeats() && seat !in prior)
            require(old != current && old.precedes(current))
        }
    }

    private fun validatePublicPositions(game: CampaignSessionV2) {
        val hidden = game.privateStoryPositions()
        val later = listOfNotNull(thirdWindow, fourthWindow, fifthWindow).flatMap { it.positions() }
        for (position in pending + listOfNotNull(evidence) + later) {
            require(position in game.base.story.history.indices)
            val entry = game.base.story.history[position]
            require(position !in hidden && entry.hero.kind == MoveKind.FREE && entry.gm.kind == NarrationKind.SCENE)
        }
    }

    fun afterEncounterChange() = if (prior.isEmpty() && priorSkills == null) this else copy(prior = emptySet(), priorSkills = null)

    /** Records this seat's first award once, preserving any encounter's original sheet before the actor advances. */
    fun apply(game: CampaignSessionV2, sheet: CharacterSheet, gain: LevelGain): CampaignSessionV2 {
        val seat = game.base.active
        require(evidence != null && seat !in gains)
        val freeze = if (seat in game.encounterSeats()) prior + seat else prior
        val next = copy(gains = gains + (seat to gain), prior = freeze)
        return game.copy(growth = next, actors = game.actors + (seat to gain.apply(sheet, game.actor())))
    }

    fun review(game: CampaignSessionV2, director: StoryPort): CampaignGrowth {
        val result = MilestoneWindow(pending, evidence).review(game, director)
        return copy(pending = result.pending, evidence = result.evidence)
    }
}

internal fun CampaignSessionV2.encounterSeats(): Set<String> = party?.challenge?.heroes?.map { it.initial.hero }?.toSet()
    ?: setOfNotNull(battle?.initial?.hero)

internal enum class GrowthMode { WAIT, LOCKED, REVIEW, CHOOSE, EARNED }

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
        "modifier" to sheet.initialScores.constitution.modifier(),
        "fixedGain" to LevelGain.fixedGain(sheet),
        "rollGains" to firstGrowthRollGains(sheet),
        "evidence" to reason,
        "face" to gain?.face,
        "gain" to gain?.gain,
    )
    val later = thirdView(sheet, gain, free) + fourthView(sheet, gain, free) + fifthView(sheet, gain, free)
    return mapOf("growth" to (view + skillChoiceView(sheet, gain) + later))
}

private fun skillChoiceView(sheet: CharacterSheet, gain: LevelGain?): Map<String, Any> {
    if (gain == null) return emptyMap()
    return when (sheet.basis) {
        ClassBasis.BARD -> {
            if (gain.bardExpertise == null) {
                mapOf("expertiseOptions" to sheet.proficientSkills.map { it.name }.sorted())
            } else {
                mapOf("expertiseChosen" to gain.bardExpertise.map { it.name })
            }
        }
        ClassBasis.WIZARD -> {
            if (gain.scholar == null) {
                mapOf("scholarOptions" to scholarOptions(sheet).map { it.name }.sorted())
            } else {
                mapOf("scholarChosen" to gain.scholar.name)
            }
        }
        else -> emptyMap()
    }
}

/**
 * Routes first and later awards plus explicit skill choices through the current seat's [CampaignGrowth] ledger.
 * Preparation checks eligibility before returning an operation that may spend the single HP roll.
 */
internal fun CampaignSessionV2.prepareGrowth(
    cmd: CampaignCommand,
    engine: CampaignBattle,
    director: StoryPort,
    dice: DicePort,
): () -> CampaignSessionV2 {
    require(cmd.seat in actors && base.phase == CampaignPhase.PLAY && finale == null)
    val ledger = requireNotNull(growth)
    val decision = cmd.text("decision")
    val mode = growthMode(freeForDecision(engine))
    if (decision == "SCHOLAR") {
        return prepareScholar(cmd, engine, ledger)
    }
    if (decision == "EXPERTISE") {
        return prepareBardExpertise(cmd, engine, ledger)
    }
    if (mode == GrowthMode.EARNED) return prepareLater(cmd, engine, director, dice, ledger)
    if (decision == "REVIEW") {
        cmd.fields("decision")
        require(mode == GrowthMode.REVIEW)
        val next = ledger.review(this, director)
        return { copy(growth = next) }
    }
    require(mode == GrowthMode.CHOOSE && decision in setOf("FIXED", "ROLL"))
    val sheet = sheet(engine.armorTable)
    val style = cmd.growthStyle(sheet.basis)
    return { ledger.apply(this, sheet, LevelGain.award(sheet, decision == "ROLL", dice).copy(fightingStyle = style)) }
}

private fun CampaignCommand.growthStyle(basis: ClassBasis): FightingStyle? {
    if (input.has("fightingStyle")) fields("decision", "fightingStyle") else fields("decision")
    val style = input.get("fightingStyle")?.let { FightingStyle.valueOf(it.text()) }
    require(style == null || basis in fightingStyleClasses)
    return style
}

private fun CampaignSessionV2.prepareBardExpertise(
    cmd: CampaignCommand,
    engine: CampaignBattle,
    ledger: CampaignGrowth,
): () -> CampaignSessionV2 {
    cmd.fields("decision", "skills")
    require(freeForDecision(engine) && actor().currentHp > 0)
    val sheet = sheet(engine.armorTable)
    val old = requireNotNull(ledger.gains[base.active])
    require(sheet.basis == ClassBasis.BARD && old.bardExpertise == null)
    val raw = cmd.input.path("skills")
    require(raw.isArray && raw.size() == 2 && raw.all { it.isTextual })
    val skills = raw.map { Skill.valueOf(it.textValue()) }.sortedBy { it.name }
    val next = old.copy(jackOfAllTrades = true, bardExpertise = skills)
    next.validate(sheet)
    val freeze = frozenSkills(ledger, old)
    return { copy(growth = ledger.copy(gains = ledger.gains + (base.active to next), priorSkills = freeze)) }
}

private fun CampaignSessionV2.prepareScholar(
    cmd: CampaignCommand,
    engine: CampaignBattle,
    ledger: CampaignGrowth,
): () -> CampaignSessionV2 {
    cmd.fields("decision", "skill")
    require(freeForDecision(engine) && actor().currentHp > 0)
    val sheet = sheet(engine.armorTable)
    val old = requireNotNull(ledger.gains[base.active])
    require(sheet.basis == ClassBasis.WIZARD && old.scholar == null)
    val skill = Skill.valueOf(cmd.text("skill"))
    val next = old.copy(scholar = skill)
    next.validate(sheet)
    val freeze = frozenSkills(ledger, old)
    return { copy(growth = ledger.copy(gains = ledger.gains + (base.active to next), priorSkills = freeze)) }
}

/**
 * Проекция первого повышения перечисляет фактические прибавки из [LevelHitPoints], как и [LevelGain.award].
 * Телефон получает готовые значения с Телосложением, минимумом и бонусом вида, не повторяя правило здоровья.
 */
internal fun firstGrowthRollGains(sheet: CharacterSheet): List<Int> = (1..sheet.hitDie.value).map { LevelHitPoints.amount(sheet, it) }
