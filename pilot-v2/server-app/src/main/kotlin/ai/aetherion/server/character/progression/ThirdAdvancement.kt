package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.DicePort

/** Keeps the earliest [LevelGain] used by an encounter so later choices cannot rewrite its replayed mechanics. */
internal fun CampaignGrowth.freeze(seat: String, old: LevelGain): Map<String, LevelGain> = mapOf(seat to old) + priorSkills.orEmpty()

/** Permits only additive receipt choices; a recorded HP result, skill or subclass cannot be replaced during replay. */
internal fun LevelGain.precedes(current: LevelGain): Boolean {
    if (!keepsAwards(current)) return false
    if (bardExpertise != null && bardExpertise != current.bardExpertise) return false
    if (scholar != null && scholar != current.scholar) return false
    if (!keepsBardTraining(current)) return false
    return current.copy(
        jackOfAllTrades = jackOfAllTrades,
        bardExpertise = bardExpertise,
        scholar = scholar,
        third = third,
        fourth = fourth,
        fifth = fifth,
    ) == this
}

private fun LevelGain.keepsAwards(current: LevelGain): Boolean = (third == null || third == current.third) &&
    (fourth == null || fourth == current.fourth) &&
    (fifth == null || fifth == current.fifth)

private fun LevelGain.keepsBardTraining(current: LevelGain): Boolean =
    jackOfAllTrades == current.jackOfAllTrades || jackOfAllTrades == null && current.bardExpertise != null

/** All post-second-level awards use the same eligibility and disclosure checks. */
internal fun CampaignSessionV2.laterMode(award: LevelAward?, window: MilestoneWindow?, free: Boolean): GrowthMode = when {
    award != null -> GrowthMode.EARNED
    !free || actor().currentHp == 0 -> GrowthMode.LOCKED
    window?.evidence != null -> GrowthMode.CHOOSE
    !window?.pending.isNullOrEmpty() -> GrowthMode.REVIEW
    else -> GrowthMode.WAIT
}

internal fun CampaignSessionV2.frozenSkills(ledger: CampaignGrowth, old: LevelGain): Map<String, LevelGain>? =
    if (base.active in encounterSeats() && base.active !in ledger.prior) ledger.freeze(base.active, old) else ledger.priorSkills

/** Projects server-computed HP choices; before award, the displayed [HeroSubclass] is a preview rather than consent. */
internal fun CampaignSessionV2.thirdView(sheet: CharacterSheet, gain: LevelGain?, free: Boolean): Map<String, Any> {
    if (gain == null) return emptyMap()
    val mode = laterMode(gain.third, growth?.thirdWindow, free)
    val evidence = growth?.thirdWindow?.evidence?.takeIf { mode == GrowthMode.CHOOSE || mode == GrowthMode.EARNED }
    val path = gain.third?.subclass ?: HeroSubclass.forClass(sheet.basis)
    val third = mapOf(
        "basis" to sheet.basis.name,
        "fixedGain" to LevelHitPoints.amount(sheet, null, path),
        "rollGains" to (1..sheet.hitDie.value).map { LevelHitPoints.amount(sheet, it, path) },
        "mode" to mode.name,
        "subclass" to path.name,
        "evidence" to evidence?.let { base.story.history[it].gm.development },
        "face" to gain.third?.face,
        "gain" to gain.third?.gain,
    )
    return mapOf("third" to third)
}

/** Review a new shared milestone or prepare a private award. No random number is sampled during validation. */
internal fun CampaignSessionV2.prepareLater(
    cmd: CampaignCommand,
    engine: CampaignBattle,
    director: StoryPort,
    dice: DicePort,
    ledger: CampaignGrowth,
): () -> CampaignSessionV2 {
    val old = ledger.gains.getValue(base.active)
    val step = LaterMilestone.forSeat(old)
    val window = step.window(ledger)
    val mode = laterMode(null, window, freeForDecision(engine))
    val decision = cmd.text("decision")
    if (decision == "REVIEW") {
        cmd.fields("decision")
        require(mode == GrowthMode.REVIEW)
        val next = requireNotNull(window).review(this, director).takeIf { it.positions().isNotEmpty() }
        val reviewed = step.replace(ledger, next)
        return { copy(growth = reviewed) }
    }
    require(mode == GrowthMode.CHOOSE && decision in setOf("FIXED", "ROLL"))
    val sheet = sheet(engine.armorTable)
    val choose = cmd.choiceFor(step, sheet, decision == "ROLL", dice)
    val frozen = frozenSkills(ledger, old)
    return {
        val award = choose()
        val updated = when (award) {
            is ThirdLevelGain -> old.copy(third = award)
            is FourthLevelGain -> old.copy(fourth = award)
            is FifthLevelGain -> old.copy(fifth = award)
            is LevelGain -> error("First award has a separate entry point")
        }
        val next = ledger.copy(gains = ledger.gains + (base.active to updated), priorSkills = frozen)
        copy(growth = next, actors = actors + (base.active to award.apply(sheet, actor())))
    }
}

private fun CampaignCommand.choiceFor(step: LaterMilestone, sheet: CharacterSheet, roll: Boolean, dice: DicePort): () -> LevelAward =
    when (step) {
        LaterMilestone.FIFTH -> {
            fields("decision")
            fun() = FifthLevelGain.award(sheet, roll, dice)
        }
        LaterMilestone.THIRD -> {
            fields("decision", "subclass")
            val path = HeroSubclass.valueOf(text("subclass"))
            require(path.basis == sheet.basis)
            fun() = ThirdLevelGain.award(sheet, path, roll, dice)
        }
        LaterMilestone.FOURTH -> fourthChoice(sheet, roll, dice)
    }

private fun CampaignCommand.fourthChoice(sheet: CharacterSheet, roll: Boolean, dice: DicePort): () -> FourthLevelGain {
    fields("decision", "abilities")
    val raw = input.path("abilities")
    require(raw.isArray && raw.size() == 2 && raw.all { it.isTextual })
    val choices = raw.map { CheckAbility.valueOf(it.textValue()) }
    require(ScoreImprovement(choices).allowed(sheet.scores))
    return { FourthLevelGain.award(sheet, choices, roll, dice) }
}
