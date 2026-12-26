package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.DexterityModifierCap

data class HeroArmorEntry(
    val baseAc: ArmorClass,
    val addsDexModifier: Boolean,
    val dexModifierCap: DexterityModifierCap?,
    val bonusArmorClass: Boolean,
    val stealthDisadvantage: Boolean,
    val strengthMinimum: AbilityScore?,
)

/** One immutable snapshot, loaded through the domain port rather than a storage dependency. */
class HeroArmorTable private constructor(entries: Map<HeroArmor, HeroArmorEntry>) {
    private val entries = entries.toMap()

    operator fun get(armor: HeroArmor): HeroArmorEntry = requireNotNull(entries[armor])

    companion object {
        fun load(catalog: CatalogRepository): HeroArmorTable {
            val entries = HeroArmor.entries.associateWith { armor ->
                val record = requireNotNull(catalog.findRecord(armor.blueprintId)) { "Missing armor: ${armor.blueprintId.raw}" }
                entry(armor, record)
            }
            require(entries.keys.size == HeroArmor.entries.size)
            return HeroArmorTable(entries)
        }

        private fun entry(armor: HeroArmor, record: CatalogRecord): HeroArmorEntry {
            require(record.id == armor.blueprintId)
            require(record.domain == CatalogDomain.ARMOR && record.admission == CatalogAdmission.ACCEPTED)
            require(record.facts.monster == null && record.facts.spell == null)
            val equipment = requireNotNull(record.facts.equipment)
            require(equipment.weapon == null && equipment.damageDice == null && equipment.fixedDamage == null && equipment.mastery == null)
            val facts = requireNotNull(equipment.armor)
            val result = HeroArmorEntry(
                requireNotNull(equipment.baseAc),
                requireNotNull(facts.addsDexModifier),
                facts.dexModifierCap,
                requireNotNull(facts.bonusArmorClass),
                requireNotNull(facts.stealthDisadvantage),
                facts.strengthMinimum,
            )
            require(result.baseAc.value > 0)
            validateCategory(armor.category, result)
            return result
        }

        private fun validateCategory(category: HeroArmorCategory, entry: HeroArmorEntry) {
            require(entry.bonusArmorClass == (category == HeroArmorCategory.SHIELD))
            require(entry.strengthMinimum == null || category == HeroArmorCategory.HEAVY)
            when (category) {
                HeroArmorCategory.LIGHT -> require(entry.addsDexModifier && entry.dexModifierCap == null)
                HeroArmorCategory.MEDIUM -> require(entry.addsDexModifier && entry.dexModifierCap?.value == 2)
                HeroArmorCategory.HEAVY, HeroArmorCategory.SHIELD -> {
                    require(!entry.addsDexModifier)
                    require(entry.dexModifierCap == null || entry.dexModifierCap.value == 0)
                }
            }
        }
    }
}
