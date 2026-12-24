package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.Component
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.server.EquipmentRecipeFixtures.decoded
import ai.aetherion.server.EquipmentRecipeFixtures.recipe
import ai.aetherion.server.EquipmentRecipeFixtures.weapon
import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

class EquipmentCatalogBoundaryTest {
    private val mapper = ObjectMapper()
    private val source = Path.of(System.getProperty("aetherion.root"), "data/catalog-v2.sqlite")

    @Test
    fun `catalog preserves reach thrown versatile ranged and fixed damage through real recipe boundary`() {
        SqliteCatalogAdapter(source, expectedCatalogHash()).use { catalog ->
            val reach = weapon(catalog, "pike")
            assertEquals(10, reach.normalRangeFt.value)
            assertEquals(10, reach.longRangeFt.value)
            assertEquals(true, WeaponProperty.REACH in reach.properties)
            val thrown = weapon(catalog, "dagger")
            assertEquals(5, thrown.normalRangeFt.value)
            assertEquals(20, thrown.thrownRangeFt?.value)
            assertEquals(60, thrown.longThrownRangeFt?.value)
            assertEquals(false, thrown.ranged)
            assertEquals(10, weapon(catalog, "longsword").versatileDamage?.sides?.value)
            val fixed = weapon(catalog, "blowgun")
            assertEquals(1, fixed.fixedDamage)
            assertNull(fixed.damage)
            assertEquals(25, fixed.normalRangeFt.value)
            assertEquals(100, fixed.longRangeFt.value)
        }
    }

    @Test
    fun `server rejects unauthorized AI capabilities while preserving approved baton and lantern`() {
        SqliteCatalogAdapter(source, expectedCatalogHash()).use { catalog ->
            val baton = recipe(catalog, "club")
            baton.withArray("components").add(mapper.readTree("""{"type":"LightEmitterComponent","brightFt":20,"dimFt":40}"""))
            CatalogBlueprints(catalog).resolve(decoded(baton))
            val lantern = baton.deepCopy()
            lantern.remove("baseBlueprintId")
            lantern.withArray("components").remove(0)
            CatalogBlueprints(catalog).resolve(decoded(lantern))
            val forbidden = baton.deepCopy()
            forbidden.withArray("components").add(mapper.readTree("""{"type":"ConsumableComponent","useId":"wish","charges":1}"""))
            val failure = assertThrows(SessionRefused::class.java) { CatalogBlueprints(catalog).resolve(decoded(forbidden)) }
            assertEquals(SessionRefused.Reason.UNAUTHORIZED_COMPONENTS, failure.reason)
            val authorized = object : AdditionalComponentPolicy {
                override fun allows(base: CatalogDomain?, components: List<Component>): Boolean = true
            }
            CatalogBlueprints(catalog, authorized).resolve(decoded(forbidden))
        }
    }
}
