package ai.aetherion.server

import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.modifier
import ai.aetherion.rules.DicePort

/** SRD 5.2.1, pp.28–82: stable paths tied to [ClassBasis], never inferred from a fictional title or translation. */
internal enum class HeroSubclass(val basis: ClassBasis) {
    BERSERKER(ClassBasis.BARBARIAN),
    LORE(ClassBasis.BARD),
    LIFE(ClassBasis.CLERIC),
    LAND(ClassBasis.DRUID),
    CHAMPION(ClassBasis.FIGHTER),
    OPEN_HAND(ClassBasis.MONK),
    DEVOTION(ClassBasis.PALADIN),
    HUNTER(ClassBasis.RANGER),
    THIEF(ClassBasis.ROGUE),
    DRACONIC(ClassBasis.SORCERER),
    FIEND(ClassBasis.WARLOCK),
    EVOKER(ClassBasis.WIZARD),
    ;

    companion object {
        fun forClass(basis: ClassBasis): HeroSubclass = entries.single { it.basis == basis }
    }
}

/**
 * The 2-to-3 receipt attached to [LevelGain.third]; it retains the explicitly submitted [HeroSubclass].
 * [LevelAward] supplies the common actor transition while this receipt owns subclass HP and defence changes.
 */
@JvmRecord
internal data class ThirdLevelGain(override val face: Int?, override val gain: Int, val subclass: HeroSubclass) : LevelAward {
    init {
        require(gain > 0 && (face == null || face in 1..12))
    }

    override fun validate(sheet: CharacterSheet) {
        require(sheet.basis == subclass.basis)
        require(gain == LevelHitPoints.amount(sheet, face, subclass))
    }

    override fun checkTransition(sheet: CharacterSheet) = require(sheet.level.value == 2)

    override fun defenseChange(sheet: CharacterSheet): Int = sheet.draconicDefense(subclass)

    companion object {
        /** Rejects an incompatible source level or subclass before [LevelHitPoints.roll] can consume randomness. */
        fun award(sheet: CharacterSheet, subclass: HeroSubclass, roll: Boolean, dice: DicePort): ThirdLevelGain {
            require(sheet.level.value == 2 && subclass.basis == sheet.basis)
            val face = LevelHitPoints.roll(sheet, roll, dice)
            return ThirdLevelGain(face, LevelHitPoints.amount(sheet, face, subclass), subclass)
        }
    }
}

/**
 * Выбирает лучшую из обычной и драконьей формул КД без брони (SRD 5.2, с. 69 и 177).
 * Возвращает только прирост к обычному КД для [CharacterSheet] и [ThirdLevelGain.defenseChange]:
 * отрицательная Харизма не отнимает доступную обычную защиту, положительная улучшает её.
 */
internal fun CharacterSheet.draconicDefense(path: HeroSubclass?, values: AbilityScores = scores): Int =
    if (path == HeroSubclass.DRACONIC && armor == null) maxOf(0, values.charisma.modifier()) else 0
