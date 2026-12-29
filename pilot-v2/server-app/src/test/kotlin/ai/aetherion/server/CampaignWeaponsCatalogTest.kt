package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.WeaponCategory
import ai.aetherion.domain.WeaponFacts
import ai.aetherion.domain.WeaponProperty
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class CampaignWeaponsCatalogTest {
    @Test
    fun allNineteenOptionsPreserveExactCatalogDamageAndProperties() = catalog { catalog ->
        val weapons = CampaignWeapons(catalog)
        val options = weapons.options()
        assertEquals(19, options.size)
        assertEquals(19, options.map { it["id"] }.distinct().size)
        val fighter = sheet(ClassBasis.FIGHTER)
        val freeHand = characterInput(ClassBasis.FIGHTER).copy(shield = false).build(hero(ClassBasis.FIGHTER))
        options.forEach { option ->
            assertEquals(setOf("id", "finesse", "versatile"), option.keys)
            val id = option.getValue("id") as String
            val facts = requireNotNull(catalog.findRecord(BlueprintId(id))?.facts?.equipment?.weapon)
            val resolved = weapons.resolve(fighter, id, "STR")
            assertEquals(id, resolved.id)
            assertEquals("STR", resolved.ability)
            assertEquals(facts.damage, resolved.strike.dice)
            assertEquals(facts.fixedDamage, resolved.strike.fixed)
            assertEquals(facts.damageType, resolved.strike.type)
            assertEquals(WeaponProperty.FINESSE in facts.properties, option["finesse"])
            assertEquals(WeaponProperty.VERSATILE in facts.properties, option["versatile"])
            assertEquals(weapons.resolve(freeHand, id, "STR").twoHandedStrike != null, option["versatile"])
            assertEquals(null, resolved.twoHandedStrike)
            assertFalse(facts.ranged)
            assertFalse(WeaponProperty.REACH in facts.properties)
            assertEquals(1, facts.handsRequired.value)
            assertEquals(5, resolved.attackBonus)
            assertEquals(3, resolved.damageModifier)
        }
    }

    @Test
    fun dexterityRequiresExplicitFinesseAndNeverReplacesChosenStrength() = catalog { catalog ->
        val weapons = CampaignWeapons(catalog)
        val fighter = sheet(ClassBasis.FIGHTER)
        assertEquals(5, weapons.resolve(fighter, "weapon:dagger", "STR").attackBonus)
        val dexterity = weapons.resolve(fighter, "weapon:dagger", "DEX")
        assertEquals(4, dexterity.attackBonus)
        assertEquals(2, dexterity.damageModifier)
        listOf("weapon:club", "weapon:spear", "weapon:javelin", "weapon:longsword").forEach { id ->
            assertThrows(IllegalArgumentException::class.java) { weapons.resolve(fighter, id, "DEX") }
        }
        listOf("", "dex", "WIS", "STR ").forEach { ability ->
            assertThrows(IllegalArgumentException::class.java) { weapons.resolve(fighter, "weapon:dagger", ability) }
        }
    }

    @Test
    fun categoriesAndClassTrainingControlOnlyAttackProficiency() = catalog { catalog ->
        val weapons = CampaignWeapons(catalog)
        val wizard = sheet(ClassBasis.WIZARD)
        assertEquals(5, weapons.resolve(wizard, "weapon:mace", "STR").attackBonus)
        assertEquals(3, weapons.resolve(wizard, "weapon:longsword", "STR").attackBonus)
        assertEquals(3, weapons.resolve(wizard, "weapon:longsword", "STR").damageModifier)
        assertEquals(3, weapons.resolve(sheet(ClassBasis.MONK), "weapon:rapier", "STR").attackBonus)
        assertEquals(5, weapons.resolve(sheet(ClassBasis.MONK), "weapon:scimitar", "STR").attackBonus)
        assertEquals(5, weapons.resolve(sheet(ClassBasis.ROGUE), "weapon:rapier", "STR").attackBonus)
        assertEquals(3, weapons.resolve(sheet(ClassBasis.ROGUE), "weapon:longsword", "STR").attackBonus)
        assertEquals(5, weapons.resolve(sheet(ClassBasis.CLERIC), "weapon:longsword", "STR").attackBonus)
    }

    @Test
    fun negativeAbilityModifierStaysSignedAndSeparateFromBaseDice() = catalog { catalog ->
        val weapons = CampaignWeapons(catalog)
        val weak = characterInput(ClassBasis.FIGHTER).copy(strength = 9, dexterity = 7).build(hero(ClassBasis.FIGHTER))
        val strength = weapons.resolve(weak, "weapon:dagger", "STR")
        assertEquals(1, strength.attackBonus)
        assertEquals(-1, strength.damageModifier)
        val dexterity = weapons.resolve(weak, "weapon:dagger", "DEX")
        assertEquals(0, dexterity.attackBonus)
        assertEquals(-2, dexterity.damageModifier)
        assertEquals(1, dexterity.strike.dice?.count?.value)
        assertEquals(4, dexterity.strike.dice?.sides?.value)
    }

    @Test
    fun versatileAndThrownStillUseOrdinaryOneHandedMeleeDice() = catalog { catalog ->
        val weapons = CampaignWeapons(catalog)
        val fighter = sheet(ClassBasis.FIGHTER)
        assertEquals(6, weapons.resolve(fighter, "weapon:quarterstaff", "STR").strike.dice?.sides?.value)
        assertEquals(6, weapons.resolve(fighter, "weapon:spear", "STR").strike.dice?.sides?.value)
        assertEquals(8, weapons.resolve(fighter, "weapon:longsword", "STR").strike.dice?.sides?.value)
        assertEquals(8, weapons.resolve(fighter, "weapon:trident", "STR").strike.dice?.sides?.value)
    }
}

internal class CampaignWeaponsBoundaryTest {
    @Test
    fun changedReviewedDamageFailsClosedEvenForAKnownAcceptedKey() = catalog { catalog ->
        val hostile = object : CatalogRepository by catalog {
            override fun listAccepted(domain: CatalogDomain): List<CatalogRecord> =
                catalog.listAccepted(domain).mapNotNull { findRecord(it.id) }

            override fun findRecord(id: BlueprintId): CatalogRecord? = catalog.findRecord(id)?.let { row ->
                if (id.raw != "weapon:dagger") return@let row
                val equipment = requireNotNull(row.facts.equipment)
                val facts = requireNotNull(equipment.weapon)
                val changed = WeaponFacts(
                    facts.properties, facts.damageType, DamageDice(DiceCount(1), DieSides(8)), null, facts.mastery,
                    facts.ranged, facts.normalRange, facts.longRange, facts.versatileDamage,
                )
                row.copy(facts = row.facts.copy(equipment = equipment.copy(weapon = changed)))
            }
        }
        assertThrows(IllegalArgumentException::class.java) { CampaignWeapons(hostile) }
    }

    @Test
    fun excludedOrAliasedIdsAreRejectedRatherThanSubstituted() = catalog { catalog ->
        val weapons = CampaignWeapons(catalog)
        val fighter = sheet(ClassBasis.FIGHTER)
        listOf(
            "dagger", "weapon:Dagger", "weapon:dagger ", "weapon:greatclub", "weapon:whip", "weapon:dart", "weapon:blowgun",
            "weapon:lance", "weapon:greatsword", "weapon:unknown", "armor:shield",
        ).forEach { id ->
            assertThrows(IllegalArgumentException::class.java) { weapons.resolve(fighter, id, "STR") }
        }
    }

    @Test
    fun invalidCatalogIdentityAdmissionDomainMagicAndShapeFailClosed() = catalog { catalog ->
        val dagger = BlueprintId("weapon:dagger")
        val transforms: List<(CatalogRecord) -> CatalogRecord?> = listOf(
            { null },
            { it.copy(id = BlueprintId("weapon:rapier")) },
            { it.copy(admission = CatalogAdmission.REFERENCE) },
            { it.copy(domain = CatalogDomain.MAGIC_ITEM) },
            { it.copy(category = null) },
            { it.copy(category = WeaponCategory.MARTIAL_MELEE) },
            { it.copy(magicNature = MagicNature.CONFIRMED_YES) },
            { it.copy(facts = it.facts.copy(equipment = null)) },
            { it.copy(facts = it.facts.copy(equipment = it.facts.equipment?.copy(weapon = null))) },
            { catalog.findRecord(BlueprintId("weapon:whip"))?.copy(id = dagger) },
            { catalog.findRecord(BlueprintId("weapon:dart"))?.copy(id = dagger) },
            { catalog.findRecord(BlueprintId("weapon:greatclub"))?.copy(id = dagger) },
        )
        transforms.forEach { transform ->
            val hostile = object : CatalogRepository by catalog {
                override fun listAccepted(domain: CatalogDomain): List<CatalogRecord> =
                    catalog.listAccepted(domain).mapNotNull { row -> if (row.id == dagger) transform(row) else row }

                override fun findRecord(id: BlueprintId): CatalogRecord? =
                    if (id == dagger) transform(requireNotNull(catalog.findRecord(id))) else catalog.findRecord(id)
            }
            assertThrows(IllegalArgumentException::class.java) { CampaignWeapons(hostile) }
        }
        val unknown = object : CatalogRepository by catalog {
            override fun findRecord(id: BlueprintId): CatalogRecord? = catalog.findRecord(id)?.copy(magicNature = MagicNature.UNKNOWN)
        }
        assertTrue(CampaignWeapons(unknown).options().isNotEmpty())
        assertEquals(5, CampaignWeapons(unknown).resolve(sheet(ClassBasis.FIGHTER), dagger.raw, "STR").attackBonus)
    }
}

private fun sheet(basis: ClassBasis) = characterInput(basis).build(hero(basis))

private fun catalog(action: (CatalogRepository) -> Unit) {
    val path = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
    SqliteCatalogAdapter(path, expectedCatalogHash()).use(action)
}
