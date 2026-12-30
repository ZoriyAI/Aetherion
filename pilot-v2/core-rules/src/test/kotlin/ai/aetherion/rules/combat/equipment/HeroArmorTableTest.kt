package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.DexterityModifierCap
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class HeroArmorTableTest {
    @Test
    fun exactThirteenAcceptedRowsAreRequired() {
        assertThrows(IllegalArgumentException::class.java) { HeroArmorTable.load(armorTestCatalog(armorTestRecords().drop(1))) }
        reject { it.copy(admission = CatalogAdmission.REFERENCE) }
        reject { it.copy(domain = CatalogDomain.GEAR) }
        reject { it.copy(facts = it.facts.copy(equipment = null)) }
        reject { it.copy(facts = it.facts.copy(equipment = it.facts.equipment!!.copy(baseAc = null))) }
    }

    @Test
    fun absentOrContradictoryArmorFactsRejectInsteadOfFallingBack() {
        reject { row -> changed(row) { it.copy(stealthDisadvantage = null) } }
        reject { row -> changed(row) { it.copy(bonusArmorClass = true) } }
        reject { row -> changed(row) { it.copy(addsDexModifier = false) } }
        val records = armorTestRecords().map { row ->
            if (row.id == HeroArmor.HIDE.blueprintId) changed(row) { it.copy(dexModifierCap = DexterityModifierCap(3)) } else row
        }
        assertThrows(IllegalArgumentException::class.java) { HeroArmorTable.load(armorTestCatalog(records)) }
    }

    @Test
    fun tableRetainsCatalogNumbersAndSnapshotsTheRepository() {
        val original = armorTestRecords()
        val changed = original.map { row ->
            if (row.id == HeroArmor.LEATHER.blueprintId) {
                row.copy(facts = row.facts.copy(equipment = row.facts.equipment!!.copy(baseAc = ArmorClass(12))))
            } else {
                row
            }
        }
        val table = HeroArmorTable.load(armorTestCatalog(changed))
        assertEquals(12, table[HeroArmor.LEATHER].baseAc.value)
        val ten = AbilityScore(10)
        val scores = AbilityScores(ten, ten, ten, ten, ten, ten)
        val profile = HeroArmorRules.resolve(
            scores,
            HeroArmor.LEATHER,
            false,
            setOf(HeroArmorCategory.LIGHT),
            CharacterSheetDefense.STANDARD,
            table,
        )
        assertEquals(12, profile.armorClass.value)
        assertEquals(11, HeroArmorTable.load(armorTestCatalog(original))[HeroArmor.LEATHER].baseAc.value)
    }

    private fun reject(transform: (CatalogRecord) -> CatalogRecord) {
        val records = armorTestRecords().map { if (it.id == HeroArmor.PADDED.blueprintId) transform(it) else it }
        assertThrows(IllegalArgumentException::class.java) { HeroArmorTable.load(armorTestCatalog(records)) }
    }

    private fun changed(row: CatalogRecord, transform: (ai.aetherion.domain.ArmorFacts) -> ai.aetherion.domain.ArmorFacts): CatalogRecord {
        val equipment = requireNotNull(row.facts.equipment)
        return row.copy(facts = row.facts.copy(equipment = equipment.copy(armor = transform(requireNotNull(equipment.armor)))))
    }
}
