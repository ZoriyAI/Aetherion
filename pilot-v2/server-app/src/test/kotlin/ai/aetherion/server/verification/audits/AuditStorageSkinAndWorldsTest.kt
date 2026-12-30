package ai.aetherion.server

import ai.aetherion.ai.NetworkntAiRecipeAdapter
import ai.aetherion.ai.RecipeContext
import ai.aetherion.ai.RecipeResult
import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CommandResult
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.HitPoints
import ai.aetherion.observer.AppearanceKey
import ai.aetherion.rules.TableEngine
import ai.aetherion.skin.IcuWorldSkin
import ai.aetherion.skin.MessageArgument
import ai.aetherion.skin.MessageKey
import ai.aetherion.skin.SkinAppearance
import ai.aetherion.skin.SkinDictionary
import ai.aetherion.skin.SkinLocale
import ai.aetherion.skin.WorldSkinId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path

class AuditStorageSkinAndWorldsTest {
    private val catalogPath = Path.of("data/catalog-v2.sqlite").let {
        if (Files.exists(it)) it else Path.of("../data/catalog-v2.sqlite")
    }

    @Test
    fun `real catalog reads mech_spells casting_time`() {
        SqliteCatalogAdapter(catalogPath, expectedCatalogHash()).use { catalog ->
            val fireball = catalog.findRecord(BlueprintId("spell:fireball"))
            assertNotNull(fireball)
            assertEquals("1 Action", fireball!!.facts.spell?.castingTime)
            val shield = catalog.findRecord(BlueprintId("spell:shield"))
            assertNotNull(shield)
            assertEquals(true, shield!!.facts.spell?.castingTime?.startsWith("1 Reaction"))
        }
    }

    @Test
    fun `SaveSchema does not spawn redundant backups on repeated reopens`(@TempDir dir: Path) {
        val db = dir.resolve("saves.sqlite")
        val backups = dir.resolve("backups")
        SqliteCampaignStorageAdapter(db, backups).use { }
        val countAfterFirst = if (Files.exists(backups)) Files.list(backups).use { it.count() } else 0L
        SqliteCampaignStorageAdapter(db, backups).use { }
        SqliteCampaignStorageAdapter(db, backups).use { }
        val countAfterThird = if (Files.exists(backups)) Files.list(backups).use { it.count() } else 0L
        assertEquals(countAfterFirst, countAfterThird)
    }

    @Test
    fun `WorldSkin formats ICU Decimal arguments in RU and EN locales`() {
        val world = WorldSkinId("audit-world")
        val app = SkinAppearance(MessageKey("item.name"), MessageKey("item.desc"))
        val ruMessages = mapOf(
            MessageKey("item.name") to "Предмет",
            MessageKey("item.desc") to "Описание",
            MessageKey("w") to "Вес: {w, number} фнт.",
        )
        val enMessages = mapOf(
            MessageKey("item.name") to "Item",
            MessageKey("item.desc") to "Description",
            MessageKey("w") to "Weight: {w, number} lb.",
        )
        val ru = SkinDictionary(world, SkinLocale.RU, ruMessages, mapOf(AppearanceKey("item.default") to app))
        val en = SkinDictionary(world, SkinLocale.EN, enMessages, mapOf(AppearanceKey("item.default") to app))
        val skin = IcuWorldSkin(listOf(ru, en))
        val half = mapOf("w" to MessageArgument.Decimal(0.5))
        assertEquals("Weight: 0.5 lb.", skin.format(world, SkinLocale.EN, MessageKey("w"), half))
        assertEquals("Вес: 0,5 фнт.", skin.format(world, SkinLocale.RU, MessageKey("w"), half))
    }

    @Test
    fun `six independent worlds produce identical CampaignState and LegalActions`() {
        val worlds = listOf(
            Triple("high-fantasy", "Посох дозорного", "Watchman's Rod"),
            Triple("hard-scifi", "Плазменный фонарь-дубинка", "Plasma Torch-Baton"),
            Triple("noir-dieselpunk", "Полицейский жезл с лампой", "Arc-Lamp Billy Club"),
            Triple("feudal-wuxia", "Бамбуковый фонарь стража", "Guard's Bamboo Lantern"),
            Triple("post-apoc-salvage", "Труба с динамо-фарой", "Dynamo-Lamp Pipe"),
            Triple("biopunk-coral-reef", "Коралловый жезл с полипом", "Bioluminescent Coral Baton"),
        )
        SqliteCatalogAdapter(catalogPath, expectedCatalogHash()).use { catalog ->
            val outcomes = worlds.map { simulateWorld(catalog, it.first, it.second, it.third) }
            outcomes.forEach { assertEquals(outcomes.first(), it) }
        }
    }

    private fun simulateWorld(catalog: SqliteCatalogAdapter, style: String, nameRu: String, nameEn: String): Any {
        val engine = TableEngine()
        val actor = ActorId("hero-1")
        val ctx = RecipeContext(BlueprintId("custom:club-lantern"))
        val parsed = NetworkntAiRecipeAdapter().decode(clubLanternJson(style, nameRu, nameEn), ctx) as RecipeResult.Accepted
        val bp = CatalogBlueprints(catalog).resolve(parsed)
        val initial = CampaignState(listOf(ActorStateCodec.restore(actor, HitPoints(12), HitPoints(12))))
        val spawned = (engine.spawn(initial, bp, EntityId("item-1")) as CommandResult.Accepted).state
        val equipped = (engine.equip(spawned, actor, EntityId("item-1")) as CommandResult.Accepted).state
        return equipped to engine.actions(equipped, actor)
    }

    private fun clubLanternJson(style: String, nameRu: String, nameEn: String): String {
        val weapon = """{"type":"WeaponComponent","weaponId":"club","diceCount":1,"diceSides":4,""" +
            """"damageType":"BLUDGEONING","handsRequired":1}"""
        val equip = """{"type":"EquippableComponent","slot":"MAIN_HAND","handsRequired":1}"""
        val light = """{"type":"LightEmitterComponent","brightFt":20,"dimFt":40}"""
        val magic = """{"type":"MagicStateComponent","nature":"CONFIRMED_NO","activeEffect":"INACTIVE"}"""
        val skin = """{"nameRu":"$nameRu","nameEn":"$nameEn",""" +
            """"descriptionRu":"$style","descriptionEn":"$style","worldStyle":"$style"}"""
        return """{"recipeVersion":"2.0","baseBlueprintId":"weapon:club","entityKind":"item",""" +
            """"components":[$weapon,$equip,$light,$magic],"skin":$skin}"""
    }
}
