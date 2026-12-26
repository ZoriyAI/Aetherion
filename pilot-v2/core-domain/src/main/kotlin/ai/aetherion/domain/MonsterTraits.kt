package ai.aetherion.domain

enum class Condition {
    BLINDED,
    CHARMED,
    DEAFENED,
    EXHAUSTION,
    FRIGHTENED,
    GRAPPLED,
    INCAPACITATED,
    INVISIBLE,
    PARALYZED,
    PETRIFIED,
    POISONED,
    PRONE,
    RESTRAINED,
    STUNNED,
    UNCONSCIOUS,
}

data class FireCone(val length: Feet, val dc: DifficultyClass, val dice: DiceCount, val rechargeFrom: Int) {
    init {
        require(length.value > 0 && dice.value in 1..1000 && rechargeFrom in 1..6)
    }
}

data class DailyResistance(val normal: Int, val lair: Int) {
    init {
        require(normal > 0 && lair >= normal)
    }
}

data class MonsterTraits(
    val immuneDamage: Set<DamageType> = emptySet(),
    val immuneConditions: Set<Condition> = emptySet(),
    val bloodiedFrenzy: Boolean = false,
    val fireCone: FireCone? = null,
    val legendary: DailyResistance? = null,
    val resistantDamage: Set<DamageType> = emptySet(),
    val vulnerableDamage: Set<DamageType> = emptySet(),
)
