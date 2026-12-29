package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.rules.DicePort

/** Keeps the earliest [LevelGain] used by an encounter so later choices cannot rewrite its replayed mechanics. */
internal fun CampaignGrowth.freeze(seat: String, old: LevelGain): Map<String, LevelGain> = mapOf(seat to old) + priorSkills.orEmpty()

/** Permits only additive receipt choices; a recorded HP result, skill or subclass cannot be replaced during replay. */
internal fun LevelGain.precedes(current: LevelGain): Boolean {
    if (third != null && third != current.third) return false
    if (bardExpertise != null && bardExpertise != current.bardExpertise) return false
    if (scholar != null && scholar != current.scholar) return false
    if (!keepsBardTraining(current)) return false
    return current.copy(jackOfAllTrades = jackOfAllTrades, bardExpertise = bardExpertise, scholar = scholar, third = third) == this
}

private fun LevelGain.keepsBardTraining(current: LevelGain): Boolean =
    jackOfAllTrades == current.jackOfAllTrades || jackOfAllTrades == null && current.bardExpertise != null

private fun CampaignSessionV2.nextMode(gain: LevelGain, free: Boolean): GrowthMode = when {
    gain.third != null -> GrowthMode.EARNED
    !free || actor().currentHp == 0 -> GrowthMode.LOCKED
    growth?.thirdWindow?.evidence != null -> GrowthMode.CHOOSE
    !growth?.thirdWindow?.pending.isNullOrEmpty() -> GrowthMode.REVIEW
    else -> GrowthMode.WAIT
}

/** Projects server-computed HP choices; before award, the displayed [HeroSubclass] is a preview rather than consent. */
internal fun CampaignSessionV2.thirdView(sheet: CharacterSheet, gain: LevelGain?, free: Boolean): Map<String, Any> {
    if (gain == null) return emptyMap()
    val mode = nextMode(gain, free)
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

/**
 * Validates the [MilestoneWindow] and explicit class-compatible [HeroSubclass] before returning the award operation.
 * Only that deferred operation can roll HP, so rejected choices leave RNG and the saved actor untouched.
 */
internal fun CampaignSessionV2.prepareThird(
    cmd: CampaignCommand,
    engine: CampaignBattle,
    director: StoryPort,
    dice: DicePort,
    ledger: CampaignGrowth,
): () -> CampaignSessionV2 {
    val old = ledger.gains.getValue(base.active)
    val mode = nextMode(old, freeForDecision(engine))
    val decision = cmd.text("decision")
    if (decision == "REVIEW") {
        cmd.fields("decision")
        require(mode == GrowthMode.REVIEW)
        val next = requireNotNull(ledger.thirdWindow).review(this, director).takeIf { it.positions().isNotEmpty() }
        return { copy(growth = ledger.copy(thirdWindow = next)) }
    }
    require(mode == GrowthMode.CHOOSE && decision in setOf("FIXED", "ROLL"))
    cmd.fields("decision", "subclass")
    val sheet = sheet(engine.armorTable)
    val subclass = HeroSubclass.valueOf(cmd.text("subclass"))
    require(subclass.basis == sheet.basis)
    val frozen = if (base.active in encounterSeats() && base.active !in ledger.prior) {
        ledger.freeze(base.active, old)
    } else {
        ledger.priorSkills
    }
    return {
        val award = ThirdLevelGain.award(sheet, subclass, decision == "ROLL", dice)
        val next = ledger.copy(gains = ledger.gains + (base.active to old.copy(third = award)), priorSkills = frozen)
        copy(growth = next, actors = actors + (base.active to award.apply(sheet, actor())))
    }
}
