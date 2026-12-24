package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.WeaponProperty
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

class AllWeaponRuntimeProjectionTest {
    private val root = Path.of(System.getProperty("aetherion.root"))

    @Test
    fun `all 38 reviewed weapon rows retain full mechanical projection at runtime`() {
        val keys = Files.readAllLines(root.resolve("../docs/srd-review/entities.weapon.jsonl"))
            .filter { it.isNotBlank() }.map { ObjectMapper().readTree(it).required("entityKey").textValue() }
        assertEquals(38, keys.size)
        SqliteCatalogAdapter(root.resolve("data/catalog-v2.sqlite"), expectedCatalogHash()).use { catalog ->
            keys.forEach { key ->
                assertWeapon(catalog, key)
            }
        }
    }

    private fun assertWeapon(catalog: SqliteCatalogAdapter, key: String) {
        val expected = requireNotNull(catalog.findRecord(BlueprintId(key))?.facts?.equipment?.weapon)
        val actual = EquipmentRecipeFixtures.weapon(catalog, key.removePrefix("weapon:"))
        assertEquals(expected.damage, actual.damage, key)
        assertEquals(expected.fixedDamage, actual.fixedDamage, key)
        assertEquals(expected.damageType, actual.damageType, key)
        assertEquals(expected.handsRequired, actual.handsRequired, key)
        assertEquals(expected.mastery, actual.mastery, key)
        assertEquals(expected.properties, actual.properties, key)
        assertEquals(expected.versatileDamage, actual.versatileDamage, key)
        assertEquals(expected.ranged, actual.ranged, key)
        assertEquals(WeaponProperty.FINESSE in expected.properties, actual.finesse, key)
        assertEquals(WeaponProperty.LIGHT in expected.properties, actual.light, key)
        if (WeaponProperty.THROWN in expected.properties) {
            assertEquals(expected.normalRange, actual.thrownRangeFt, key)
            assertEquals(expected.longRange, actual.longThrownRangeFt, key)
        }
    }

    @Test
    fun `AI cannot invent a catalog property alternate damage range or baseless capability`() {
        SqliteCatalogAdapter(root.resolve("data/catalog-v2.sqlite"), expectedCatalogHash()).use { catalog ->
            val recipe = EquipmentRecipeFixtures.recipe(catalog, "club")
            (recipe.required("components").get(0) as ObjectNode).putArray("properties").add("HEAVY")
            val failure = assertThrows(SessionRefused::class.java) {
                CatalogBlueprints(catalog).resolve(EquipmentRecipeFixtures.decoded(recipe))
            }
            assertEquals(SessionRefused.Reason.BASE_MISMATCH, failure.reason)
            val unknown = EquipmentRecipeFixtures.recipe(catalog, "club").put("baseBlueprintId", "weapon:invented")
            assertEquals(
                SessionRefused.Reason.UNKNOWN_BASE,
                assertThrows(SessionRefused::class.java) {
                    CatalogBlueprints(catalog).resolve(EquipmentRecipeFixtures.decoded(unknown))
                }.reason,
            )
        }
    }
}
