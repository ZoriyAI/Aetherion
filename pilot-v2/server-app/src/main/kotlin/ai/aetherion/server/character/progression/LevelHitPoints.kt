package ai.aetherion.server

import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.modifier
import ai.aetherion.rules.DicePort

/** Shared HP authority for previews, new awards and receipt validation, including species and subclass grants. */
internal object LevelHitPoints {
    /** A null result is the fixed choice; only an explicit roll request consumes [DicePort]. */
    fun roll(sheet: CharacterSheet, requested: Boolean, dice: DicePort): Int? =
        if (requested) dice.roll(sheet.hitDie).also { require(it in 1..sheet.hitDie.value) } else null

    /** Levels earned before the first score improvement retain their original Constitution and optional subclass grant. */
    fun amount(sheet: CharacterSheet, face: Int?, subclass: HeroSubclass? = null): Int =
        vitality(sheet, face, sheet.initialScores) + if (subclass == HeroSubclass.DRACONIC) 3 else 0

    /** Draconic resilience adds one per later level. A previous increase of Constitution has already been applied. */
    fun afterImprovement(sheet: CharacterSheet, face: Int?): Int = vitality(sheet, face, sheet.scores) + resilience(sheet)

    /**
     * [D&D 2024 Gaining a Level](https://www.dndbeyond.com/sources/dnd/br-2024/creating-a-character#GainingaLevel):
     * earn HP under [before], then apply the score increase
     * for every attained level. The minimum of one applies before that retroactive adjustment, even on a low roll.
     * [before] is the snapshot immediately preceding this improvement, not necessarily the original creation scores.
     * The caller supplies the receipt's actual [targetLevel]; this arithmetic does not authorize a campaign transition.
     * [FourthLevelGain] uses this owner both when awarding and when validating a saved receipt.
     */
    fun withImprovement(
        sheet: CharacterSheet,
        face: Int?,
        before: AbilityScores,
        improvement: ScoreImprovement,
        targetLevel: CharacterLevel,
    ): Int {
        val after = improvement.apply(before)
        val difference = after.constitution.modifier() - before.constitution.modifier()
        return vitality(sheet, face, before) + resilience(sheet) + targetLevel.value * difference
    }

    /** At fourth and later levels the initial three-point subclass grant has already been recorded. */
    private fun resilience(sheet: CharacterSheet): Int = if (sheet.subclass == HeroSubclass.DRACONIC) 1 else 0

    private fun vitality(sheet: CharacterSheet, face: Int?, scores: AbilityScores): Int {
        require(face == null || face in 1..sheet.hitDie.value)
        val base = face ?: (sheet.hitDie.value / 2 + 1)
        return maxOf(1, base + scores.constitution.modifier()) + sheet.hpPerLevel
    }
}
