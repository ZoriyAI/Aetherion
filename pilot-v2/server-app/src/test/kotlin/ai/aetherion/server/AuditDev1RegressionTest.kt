package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.MagicNature
import ai.aetherion.server.EquipmentRecipeFixtures.decoded
import ai.aetherion.server.EquipmentRecipeFixtures.recipe
import ai.aetherion.server.EquipmentRecipeFixtures.weapon
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

class AuditDev1RegressionTest {
    private val mapper = ObjectMapper()
    private val source = Path.of(System.getProperty("aetherion.root"), "data/catalog-v2.sqlite")

    private fun obj(json: String): ObjectNode = mapper.readTree(json) as ObjectNode

    private fun customItem(nameEn: String, material: String, extraJson: String): ObjectNode = obj(
        """{"recipeVersion":"2.0","entityKind":"item","components":[""" +
            """{"type":"MaterialPartsComponent","parts":{"body":"$material"}},""" +
            """{"type":"MagicStateComponent","nature":"CONFIRMED_NO","activeEffect":"INACTIVE"},""" +
            """$extraJson],""" +
            """"skin":{"nameRu":"Предмет","nameEn":"$nameEn","descriptionRu":"Описание","descriptionEn":"Description"}}""",
    )

    @Test
    fun `any reviewed weapon blueprint accepts mundane 20-40 ft light while rejecting overpowered light`() {
        SqliteCatalogAdapter(source, expectedCatalogHash()).use { catalog ->
            for (slug in listOf("quarterstaff", "mace", "spear", "club")) {
                val item = recipe(catalog, slug)
                item.withArray("components").add(mapper.readTree("""{"type":"LightEmitterComponent","brightFt":20,"dimFt":40}"""))
                assertTrue(CatalogBlueprints(catalog).resolve(decoded(item)).components.isNotEmpty())
            }
            val overpowered = recipe(catalog, "quarterstaff")
            overpowered.withArray("components").add(mapper.readTree("""{"type":"LightEmitterComponent","brightFt":60,"dimFt":120}"""))
            val failure = assertThrows(SessionRefused::class.java) { CatalogBlueprints(catalog).resolve(decoded(overpowered)) }
            assertEquals(SessionRefused.Reason.UNAUTHORIZED_COMPONENTS, failure.reason)
        }
    }

    @Test
    fun `mundane custom key and container with null baseBlueprintId resolve cleanly`() {
        SqliteCatalogAdapter(source, expectedCatalogHash()).use { catalog ->
            val key = customItem("Iron Gate Key", "iron", """{"type":"KeyComponent","unlocksEntityId":"door:iron-gate#1"}""")
            val pouch = customItem("Canvas Pouch", "canvas", """{"type":"ContainerComponent","capacityLb":6.0}""")
            assertEquals(3, CatalogBlueprints(catalog).resolve(decoded(key)).components.size)
            assertEquals(3, CatalogBlueprints(catalog).resolve(decoded(pouch)).components.size)
        }
    }

    @Test
    fun `unapproved consumable component remains blocked even with null baseBlueprintId`() {
        SqliteCatalogAdapter(source, expectedCatalogHash()).use { catalog ->
            val wish = customItem("Forbidden Scroll", "parchment", """{"type":"ConsumableComponent","useId":"wish","charges":1}""")
            val failure = assertThrows(SessionRefused::class.java) { CatalogBlueprints(catalog).resolve(decoded(wish)) }
            assertEquals(SessionRefused.Reason.UNAUTHORIZED_COMPONENTS, failure.reason)
        }
    }

    @Test
    fun `a mundane grant cannot add magic or exceed either light budget independently`() {
        SqliteCatalogAdapter(source, expectedCatalogHash()).use { catalog ->
            val key = customItem("Key", "iron", """{"type":"KeyComponent","unlocksEntityId":"door:gate#1"}""")
            (key.withArray("components")[1] as ObjectNode).put("nature", "CONFIRMED_YES")
            val oversized = listOf(21 to 40, 20 to 41).map { (bright, dim) ->
                val item = recipe(catalog, "spear")
                val light = """{"type":"LightEmitterComponent","brightFt":$bright,"dimFt":$dim}"""
                item.withArray("components").add(mapper.readTree(light))
                item
            }
            for (item in oversized + listOf(key)) {
                val failure = assertThrows(SessionRefused::class.java) { CatalogBlueprints(catalog).resolve(decoded(item)) }
                assertEquals(SessionRefused.Reason.UNAUTHORIZED_COMPONENTS, failure.reason)
            }
        }
    }

    @Test
    fun `six unrelated worlds share identical mechanical resolution for non-club weapon light`() {
        val worlds = listOf(
            "classic-fantasy",
            "noir-cyberpunk",
            "sunken-abyss",
            "orbital-station",
            "bronze-desert",
            "sky-archipelago",
        )
        SqliteCatalogAdapter(source, expectedCatalogHash()).use { catalog ->
            val components = worlds.map { world ->
                val staff = recipe(catalog, "quarterstaff")
                (staff.required("skin") as ObjectNode).put("nameEn", "Staff of $world").put("nameRu", "Посох $world")
                staff.withArray("components").add(mapper.readTree("""{"type":"LightEmitterComponent","brightFt":20,"dimFt":40}"""))
                val accepted = decoded(staff)
                assertEquals("Staff of $world", accepted.skin.nameEn)
                assertEquals("Посох $world", accepted.skin.nameRu)
                CatalogBlueprints(catalog).resolve(accepted).components
            }
            assertEquals(1, components.distinct().size)
        }
    }

    @Test
    fun `potion of healing is present in catalog and blowgun uses fixed damage`() {
        SqliteCatalogAdapter(source, expectedCatalogHash()).use { catalog ->
            val potion = catalog.findRecord(BlueprintId("gear:potion-of-healing"))
            assertEquals(MagicNature.CONFIRMED_YES, potion?.magicNature)
            assertEquals(1, weapon(catalog, "blowgun").fixedDamage)
        }
    }
}
