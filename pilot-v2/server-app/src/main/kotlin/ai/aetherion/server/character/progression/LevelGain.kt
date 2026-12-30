package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Skill
import com.fasterxml.jackson.annotation.JsonInclude
import com.fasterxml.jackson.databind.annotation.JsonDeserialize

internal val scholarSkills = setOf(
    Skill.ARCANA,
    Skill.HISTORY,
    Skill.INVESTIGATION,
    Skill.MEDICINE,
    Skill.NATURE,
    Skill.RELIGION,
)

internal fun scholarOptions(sheet: CharacterSheet): Set<Skill> = sheet.proficientSkills intersect scholarSkills

/**
 * The immutable first-level award and subsequent class choices stored by [CampaignGrowth].
 * [third] attaches the later receipt without replacing the original HP choice, which encounter replay may still need.
 * A null [face] records fixed HP; [LevelHitPoints] validates both fixed and rolled receipts.
 */
@JvmRecord
@JsonDeserialize(using = LevelGainReader::class)
internal data class LevelGain(
    override val face: Int?,
    override val gain: Int,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val jackOfAllTrades: Boolean? = null,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val bardExpertise: List<Skill>? = null,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val scholar: Skill? = null,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val fightingStyle: FightingStyle? = null,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val third: ThirdLevelGain? = null,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val fourth: FourthLevelGain? = null,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val fifth: FifthLevelGain? = null,
) : LevelAward {
    init {
        require(gain > 0)
        require(fourth == null || third != null)
        require(fifth == null || fourth != null)
        require(face == null || face in 1..12)
    }

    override fun validate(sheet: CharacterSheet) {
        require(sheet.level.value in CampaignLevels.supported)
        third?.validate(sheet)
        fourth?.validate(sheet)
        fifth?.validate(sheet)
        require(jackOfAllTrades == null || jackOfAllTrades && sheet.basis == ClassBasis.BARD)
        require(fightingStyle == null || sheet.basis in fightingStyleClasses)
        validateExpertise(sheet)
        scholar?.let {
            require(sheet.basis == ClassBasis.WIZARD && it in scholarOptions(sheet))
        }
        require(gain == LevelHitPoints.amount(sheet, face))
    }

    private fun validateExpertise(sheet: CharacterSheet) {
        val selected = bardExpertise ?: return
        require(sheet.basis == ClassBasis.BARD && jackOfAllTrades == true)
        require(selected.size == 2 && selected.distinct().size == 2 && sheet.proficientSkills.containsAll(selected))
    }

    override fun checkTransition(sheet: CharacterSheet) = require(sheet.level.value == 1 && third == null)

    override fun defenseChange(sheet: CharacterSheet): Int =
        (fightingStyle ?: sheet.fightingStyle).defenseBonus(sheet.armor) - sheet.fightingStyle.defenseBonus(sheet.armor)

    companion object {
        /** Creates only the 1-to-2 receipt; [LevelAward.apply] separately validates and applies the actor transition. */
        fun award(sheet: CharacterSheet, roll: Boolean, dice: DicePort): LevelGain {
            require(sheet.level.value == 1)
            val face = LevelHitPoints.roll(sheet, roll, dice)
            val gain = LevelHitPoints.amount(sheet, face)
            return LevelGain(face, gain, true.takeIf { sheet.basis == ClassBasis.BARD }).also { it.validate(sheet) }
        }

        fun fixedGain(sheet: CharacterSheet): Int = LevelHitPoints.amount(sheet, null)
    }
}
