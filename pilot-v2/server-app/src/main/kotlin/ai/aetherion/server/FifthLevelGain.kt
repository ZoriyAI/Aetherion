package ai.aetherion.server

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.proficiencyBonus
import ai.aetherion.rules.DicePort

/**
 * Fifth-level HP receipt. Earlier receipts were earned before the fourth-level score choice.
 * Only this award uses the improved Constitution, without repeating its retrospective correction.
 */
@JvmRecord
internal data class FifthLevelGain(override val face: Int?, override val gain: Int) : LevelAward {
    init {
        require(gain > 0 && (face == null || face in 1..12))
    }

    override fun validate(sheet: CharacterSheet) {
        require(sheet.subclass != null && gain == LevelHitPoints.afterImprovement(sheet, face))
    }

    override fun checkTransition(sheet: CharacterSheet) = require(sheet.level.value == 4)

    override fun defenseChange(sheet: CharacterSheet) = 0

    companion object {
        /** Check the transition before consuming the player's sole optional hit die roll. */
        fun award(sheet: CharacterSheet, roll: Boolean, dice: DicePort): FifthLevelGain {
            require(sheet.level.value == 4)
            val face = LevelHitPoints.roll(sheet, roll, dice)
            return FifthLevelGain(face, LevelHitPoints.afterImprovement(sheet, face))
        }
    }
}

/** Only the current seat gets the fifth-level preview or its saved outcome, never the shared handoff view. */
internal fun CampaignSessionV2.fifthView(sheet: CharacterSheet, gain: LevelGain?, free: Boolean): Map<String, Any> {
    if (gain?.fourth == null) return emptyMap()
    val window = growth?.fifthWindow
    val mode = laterMode(gain.fifth, window, free)
    val evidence = window?.evidence?.takeIf { mode == GrowthMode.CHOOSE || mode == GrowthMode.EARNED }
    val receipt = mapOf(
        "mode" to mode.name,
        "evidence" to evidence?.let { base.story.history[it].gm.development },
        "fixedGain" to LevelHitPoints.afterImprovement(sheet, null),
        "rollGains" to (1..sheet.hitDie.value).map { LevelHitPoints.afterImprovement(sheet, it) },
        "proficiency" to CharacterLevel(5).proficiencyBonus(),
        "face" to gain.fifth?.face,
        "gain" to gain.fifth?.gain,
    )
    return mapOf("fifth" to receipt)
}
