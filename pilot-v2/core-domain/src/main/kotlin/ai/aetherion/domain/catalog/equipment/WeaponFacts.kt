package ai.aetherion.domain

enum class WeaponProperty { AMMUNITION, FINESSE, HEAVY, LIGHT, LOADING, REACH, THROWN, TWO_HANDED, VERSATILE }

/** Base dice only; ability modifiers and critical-hit expansion belong to the rules consuming [WeaponStrike]. */
data class DamageDice(val count: DiceCount, val sides: DieSides)

/**
 * Common mechanical view of catalog [WeaponFacts] and an instance's [WeaponComponent].
 *
 * The profile owns base damage and weapon capabilities. Current ownership and occupied hands belong to
 * [EquippableComponent]; attack admission, costs and damage modifiers belong to the consuming rules.
 * Exactly one of [damage] and [fixedDamage] is present. A fixed value must not acquire synthetic dice.
 *
 * @property handsRequired The weapon's minimum grip, not the hands currently occupied by an instance.
 * @property ranged The weapon category; possessing [WeaponProperty.THROWN] does not make a melee weapon ranged.
 * @property versatileDamage Optional alternate melee dice; using them also requires the Versatile capability.
 */
sealed interface WeaponProfile {
    val properties: Set<WeaponProperty>
    val versatileDamage: DamageDice?
    val handsRequired: Hands
    val ranged: Boolean
    val damageType: DamageType
    val damage: DamageDice?
    val fixedDamage: Int?
}

/**
 * Catalog-owned weapon definition provided by the trusted content adapter.
 *
 * Construction checks structural consistency of damage, paired ranges and Versatile dice. It does not establish
 * source review or permission to execute a catalog record; the caller must check [CatalogRecord.admission].
 * [properties] is copied so an external mutable set cannot change a loaded definition.
 *
 * @property normalRange The ranged or thrown attack's normal distance; it is not the weapon's melee reach.
 * @property longRange The corresponding long distance, present exactly when [normalRange] is present.
 */
class WeaponFacts(
    properties: Set<WeaponProperty>,
    override val damageType: DamageType,
    override val damage: DamageDice?,
    override val fixedDamage: Int?,
    val mastery: WeaponMastery,
    override val ranged: Boolean,
    val normalRange: Feet?,
    val longRange: Feet?,
    override val versatileDamage: DamageDice?,
) : WeaponProfile {
    override val properties = buildSet { addAll(properties) }
    override val handsRequired = Hands(if (WeaponProperty.TWO_HANDED in properties) 2 else 1)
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
