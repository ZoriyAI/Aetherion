package ai.aetherion.server

import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.DicePort

/** Earned fixed receipts for feature boundary tests; no direct level field or fabricated resource maxima. */
internal fun fourthFeatureGain(basis: ClassBasis): LevelGain {
    val dice = DicePort { error("Fixed advancement must not roll") }
    val first = growthSheet(basis)
    val secondGain = LevelGain.award(first, false, dice)
    val second = growthSheet(basis, secondGain)
    val thirdGain = ThirdLevelGain.award(second, HeroSubclass.forClass(basis), false, dice)
    val third = growthSheet(basis, secondGain.copy(third = thirdGain))
    val fourthGain = FourthLevelGain.award(third, listOf(CheckAbility.STR, CheckAbility.DEX), false, dice)
    return secondGain.copy(third = thirdGain, fourth = fourthGain)
}

/** Extends the same earned history rather than replacing it when asserting level-five execution. */
internal fun fifthFeatureGain(basis: ClassBasis): LevelGain {
    val fourth = fourthFeatureGain(basis)
    val sheet = growthSheet(basis, fourth)
    return fourth.copy(fifth = FifthLevelGain.award(sheet, false, DicePort { error("Fixed advancement must not roll") }))
}
