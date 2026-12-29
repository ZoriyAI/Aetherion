package ai.aetherion.server

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.modifier
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.DicePort

/**
 * SRD 5.2.1, p. 23 and Ability Score Improvement. A pair encodes one +2 or two +1 increases.
 * Only canonical pairs may cross the command and save boundaries. No name or narrative determines eligibility.
 */
internal class ScoreImprovement(val abilities: List<CheckAbility>) {
    init {
        require(abilities.size == 2 && abilities.first() <= abilities.last())
    }

    fun allowed(before: AbilityScores): Boolean =
        abilities.all { ability -> ability.score(before).value + abilities.count { it == ability } <= 20 }

    fun apply(before: AbilityScores): AbilityScores {
        require(allowed(before))
        fun raised(ability: CheckAbility) = AbilityScore(ability.score(before).value + abilities.count { it == ability })
        return AbilityScores(
            raised(CheckAbility.STR),
            raised(CheckAbility.DEX),
            raised(CheckAbility.CON),
            raised(CheckAbility.INT),
            raised(CheckAbility.WIS),
            raised(CheckAbility.CHA),
        )
    }

    /** First earn the level under the original modifier. Apply the subsequent CON change even to minimum rolls. */
    fun hitPoints(sheet: CharacterSheet, face: Int?): Int {
        val before = sheet.initialScores
        val difference = apply(before).constitution.modifier() - before.constitution.modifier()
        val resilience = if (sheet.subclass == HeroSubclass.DRACONIC) 1 else 0
        return LevelHitPoints.amount(sheet, face) + resilience + FOURTH_LEVEL * difference
    }

    companion object {
        private const val FOURTH_LEVEL = 4
        val choices = CheckAbility.entries.flatMap { first ->
            CheckAbility.entries.filter { it >= first }.map { second -> ScoreImprovement(listOf(first, second)) }
        }
    }
}

/** Immutable fourth-level award. [gain] includes the retroactive CON increase, so applying it preserves wounds. */
@JvmRecord
internal data class FourthLevelGain(override val face: Int?, override val gain: Int, val abilities: List<CheckAbility>) : LevelAward {
    init {
        require(gain > 0 && (face == null || face in 1..12))
        ScoreImprovement(abilities)
    }

    override fun improvedScores(before: AbilityScores) = ScoreImprovement(abilities).apply(before)

    override fun validate(sheet: CharacterSheet) {
        require(sheet.subclass != null && gain == ScoreImprovement(abilities).hitPoints(sheet, face))
    }

    override fun checkTransition(sheet: CharacterSheet) = require(sheet.level.value == 3)

    override fun defenseChange(sheet: CharacterSheet): Int =
        sheet.defenseAt(improvedScores(sheet.scores)).armorClass.value - sheet.armorClass.value

    companion object {
        /** Eligibility precedes randomness, including when a forged client sends a capped score. */
        fun award(sheet: CharacterSheet, abilities: List<CheckAbility>, roll: Boolean, dice: DicePort): FourthLevelGain {
            val improvement = ScoreImprovement(abilities)
            require(sheet.level.value == 3 && improvement.allowed(sheet.scores))
            val face = LevelHitPoints.roll(sheet, roll, dice)
            return FourthLevelGain(face, improvement.hitPoints(sheet, face), abilities.toList())
        }
    }
}
