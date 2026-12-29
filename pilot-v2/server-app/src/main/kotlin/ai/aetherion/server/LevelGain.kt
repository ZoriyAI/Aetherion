package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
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

/** One immutable server-awarded first level increase; null face records the fixed choice. */
@JvmRecord
@JsonDeserialize(using = LevelGainReader::class)
internal data class LevelGain(
    val face: Int?,
    val gain: Int,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val jackOfAllTrades: Boolean? = null,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val bardExpertise: List<Skill>? = null,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val scholar: Skill? = null,
    @get:JsonInclude(JsonInclude.Include.NON_NULL) val fightingStyle: FightingStyle? = null,
) {
    init {
        require(gain > 0)
        require(face == null || face in 1..12)
    }

    fun validate(sheet: CharacterSheet) {
        require(sheet.level.value in 1..2)
        require(jackOfAllTrades == null || jackOfAllTrades && sheet.basis == ClassBasis.BARD)
        require(fightingStyle == null || sheet.basis in fightingStyleClasses)
        validateExpertise(sheet)
        scholar?.let {
            require(sheet.basis == ClassBasis.WIZARD && it in scholarOptions(sheet))
        }
        require(face == null || face in 1..sheet.hitDie.value)
        val base = face ?: (sheet.hitDie.value / 2 + 1)
        require(gain == gainFor(sheet, base))
    }

    private fun validateExpertise(sheet: CharacterSheet) {
        val selected = bardExpertise ?: return
        require(sheet.basis == ClassBasis.BARD && jackOfAllTrades == true)
        require(selected.size == 2 && selected.distinct().size == 2 && sheet.proficientSkills.containsAll(selected))
    }

    /** Supply the pre-advancement sheet. Existing wounds and maximum-HP reductions remain. */
    fun apply(sheet: CharacterSheet, actor: ActorRuntimeState): ActorRuntimeState {
        validate(sheet)
        require(sheet.level.value == 1)
        actor.toCombatant(sheet)
        require(actor.currentHp > 0 && !actor.death.dead)
        return actor.copy(
            armorClass = actor.armorClass +
                (fightingStyle ?: sheet.fightingStyle).defenseBonus(sheet.armor) - sheet.fightingStyle.defenseBonus(sheet.armor),
            currentHp = Math.addExact(actor.currentHp, gain),
            maxHp = Math.addExact(actor.maxHp, gain),
            availableHitDice = actor.availableHitDice + sheet.hitDie.value,
            slots = CharacterLevelSlots.advance(sheet, actor),
            resources = actor.advancedHands(sheet),
        )
    }

    companion object {
        fun award(sheet: CharacterSheet, roll: Boolean, dice: DicePort): LevelGain {
            require(sheet.level.value == 1)
            val face = if (roll) dice.roll(sheet.hitDie).also { require(it in 1..sheet.hitDie.value) } else null
            val gain = if (face == null) fixedGain(sheet) else gainFor(sheet, face)
            return LevelGain(face, gain, true.takeIf { sheet.basis == ClassBasis.BARD }).also { it.validate(sheet) }
        }

        fun fixedGain(sheet: CharacterSheet): Int = gainFor(sheet, sheet.hitDie.value / 2 + 1)

        private fun gainFor(sheet: CharacterSheet, base: Int): Int =
            maxOf(1, base + sheet.abilityModifier(CheckAbility.CON)) + sheet.hpPerLevel
    }
}
