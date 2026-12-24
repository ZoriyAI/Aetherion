package ai.aetherion.domain

enum class WeaponProperty { AMMUNITION, FINESSE, HEAVY, LIGHT, LOADING, REACH, THROWN, TWO_HANDED, VERSATILE }

data class DamageDice(val count: DiceCount, val sides: DieSides)

class WeaponFacts(
    properties: Set<WeaponProperty>,
    val damageType: DamageType,
    val damage: DamageDice?,
    val fixedDamage: Int?,
    val mastery: WeaponMastery,
    val ranged: Boolean,
    val normalRange: Feet?,
    val longRange: Feet?,
    val versatileDamage: DamageDice?,
) {
    val properties = buildSet { addAll(properties) }
    val handsRequired = Hands(if (WeaponProperty.TWO_HANDED in properties) 2 else 1)
    val diceCount get() = damage?.count
    val diceSides get() = damage?.sides

    init {
        require((damage == null) != (fixedDamage == null))
        require(fixedDamage == null || fixedDamage > 0)
        require((normalRange == null) == (longRange == null))
        require(normalRange == null || normalRange.value in 1..requireNotNull(longRange).value)
        require((ranged || WeaponProperty.THROWN in properties) == (normalRange != null))
        require((WeaponProperty.VERSATILE in properties) == (versatileDamage != null))
    }

    private fun keyFields() = listOf(
        properties,
        damageType,
        damage,
        fixedDamage,
        mastery,
        ranged,
        normalRange,
        longRange,
        versatileDamage,
    )

    override fun equals(other: Any?): Boolean = this === other || (other is WeaponFacts && keyFields() == other.keyFields())

    override fun hashCode(): Int = keyFields().hashCode()
}
