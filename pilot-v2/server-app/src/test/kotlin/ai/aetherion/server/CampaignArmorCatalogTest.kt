package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.HeroArmorTable
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.nio.file.Path

private val fixtureTable by lazy {
    val path = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
    SqliteCatalogAdapter(path, expectedCatalogHash()).use { HeroArmorTable.load(it) }
}

internal fun CharacterSheetInput.build(hero: TrialHero) = build(hero, fixtureTable)

internal class CampaignArmorCatalogTest : CampaignRuntimeFixture() {
    @Test
    fun allThirteenObjectsAreResolvedByTheirActualKeys() {
        assertEquals(13, HeroArmor.entries.map { it.blueprintId }.distinct().size)
        val path = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(path, expectedCatalogHash()).use { catalog ->
            for (armor in HeroArmor.entries) {
                val source = requireNotNull(catalog.findRecord(armor.blueprintId)?.facts?.equipment)
                val properties = requireNotNull(source.armor)
                val entry = fixtureTable[armor]
                assertEquals(source.baseAc, entry.baseAc)
                assertEquals(properties.dexModifierCap, entry.dexModifierCap)
                assertEquals(properties.strengthMinimum, entry.strengthMinimum)
                assertEquals(properties.stealthDisadvantage, entry.stealthDisadvantage)
                assertEquals(properties.bonusArmorClass, entry.bonusArmorClass)
            }
        }
    }

    @Test
    fun equippedArmorAndShieldAreResolvedBeforeAndAfterSqliteReopen() {
        send(CampaignVerb.CREATE, group)
        send(CampaignVerb.ACCEPT)
        val plate = sheet.copy(armor = HeroArmor.PLATE, shield = true)
        val result = send(CampaignVerb.SHEET, plate)
        assertEquals(20, (result["stats"] as Map<*, *>)["ac"])
        assertEquals(result, run())
        useStore {
            val saved = requireNotNull(it.load(base))
            val state = trialJson.readValue(saved.payload, CampaignSessionV2::class.java)
            assertEquals(20, state.actor().armorClass)
        }
    }
}
