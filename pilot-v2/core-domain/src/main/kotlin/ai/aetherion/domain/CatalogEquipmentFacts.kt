package ai.aetherion.domain

data class EquipmentFacts(
    val baseCostCp: Long?,
    val weightLb: Pounds?,
    val baseAc: ArmorClass?,
    val damageDice: String?,
    val fixedDamage: Int?,
    val mastery: String?,
    val weapon: WeaponFacts? = null,
    val armor: ArmorFacts? = null,
)

data class ArmorFacts(
    val addsDexModifier: Boolean?,
    val dexModifierCap: DexterityModifierCap?,
    val bonusArmorClass: Boolean?,
    val stealthDisadvantage: Boolean?,
    val strengthMinimum: AbilityScore?,
    val donTime: String?,
    val doffTime: String?,
)

@JvmInline
value class DexterityModifierCap(val value: Int) {
    init {
        require(value >= 0)
    }
}
