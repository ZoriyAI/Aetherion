package ai.aetherion.server

/** Closed player-selected SRD 5.2.1 styles; setting text cannot grant a style. */
internal enum class FightingStyle { DEFENSE, GREAT_WEAPON_FIGHTING }

internal val fightingStyleClasses = setOf(ClassBasis.FIGHTER, ClassBasis.PALADIN, ClassBasis.RANGER)

internal fun FightingStyle?.defenseBonus(armor: ai.aetherion.rules.HeroArmor?): Int =
    if (this == FightingStyle.DEFENSE && armor != null && armor != ai.aetherion.rules.HeroArmor.SHIELD) 1 else 0
