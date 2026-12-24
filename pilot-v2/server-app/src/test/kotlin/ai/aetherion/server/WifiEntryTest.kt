package ai.aetherion.server

import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.KeyComponent
import com.fasterxml.jackson.annotation.JsonInclude
import com.fasterxml.jackson.databind.ObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.CleanupMode
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path

class WifiEntryTest {
    private val root = Path.of(System.getProperty("aetherion.root"))
    private val id = CampaignId("wifi")
    private val mapper = ObjectMapper().setSerializationInclusion(JsonInclude.Include.NON_NULL)

    private fun <T> stored(directory: Path, block: (ItemSession) -> T): T =
        SqliteCatalogAdapter(root.resolve("data/catalog-v2.sqlite"), expectedCatalogHash()).use { catalog ->
            SqliteCampaignStorageAdapter(directory.resolve("campaigns.sqlite"), directory.resolve("backups")).use { saves ->
                block(ItemSession(catalog, saves))
            }
        }

    @Test
    fun `the owner receives facts and a guest receives only localized observations across restarts`(
        @TempDir(cleanup = CleanupMode.NEVER) dir: Path,
    ) {
        val grant = WifiEntry.reviewedGrant(root.resolve("examples/baton.json"))
        val before = stored(dir) { entryView(it.create(id, grant, WifiEntry.operatorScene()), ActorId("p1")) }
        assertEquals("1d4", before.details?.inspection?.weapon?.damage)
        assertEquals(20, before.details?.bright)
        assertEquals(40, before.details?.dim)
        stored(dir) {
            val table = it.resume(id)
            assertEquals(before, entryView(table, ActorId("p1")))
            val guest = entryView(table, ActorId("p2"))
            assertNull(guest.details)
            assertEquals(setOf("version", "labels"), mapper.readTree(mapper.writeValueAsString(guest)).fieldNames().asSequence().toSet())
            assertEquals(setOf("RU", "EN"), guest.labels.keys)
            assertFalse(guest.labels.values.any { label -> label in before.labels.values })
            assertThrows(IllegalArgumentException::class.java) { entryView(table, ActorId("p3")) }
        }
    }

    @Test
    fun `the server supplies a real lock target and rejects keys pointing outside the saved scene`(
        @TempDir(cleanup = CleanupMode.NEVER) dir: Path,
    ) {
        val file = dir.resolve("key.json")
        val target = WifiEntry.operatorScene().single().id
        Files.writeString(
            file,
            """{"recipeVersion":"2.0","entityKind":"item","components":[
                {"type":"MaterialPartsComponent","parts":{"body":"iron"}},
                {"type":"MagicStateComponent","nature":"CONFIRMED_NO","activeEffect":"INACTIVE"},
                {"type":"KeyComponent","unlocksEntityId":"${target.raw}"}],
                "skin":{"nameRu":"Ключ","nameEn":"Key","descriptionRu":"Железо","descriptionEn":"Iron"}}""",
        )
        val grant = WifiEntry.reviewedGrant(file)
        stored(dir) {
            assertThrows(SessionRefused::class.java) { it.create(id, grant) }
            it.create(id, grant, WifiEntry.operatorScene())
        }
        stored(dir) {
            val table = it.resume(id)
            val entities = table.campaignState().entities
            assertEquals(target, entities.mapNotNull { entity -> entity.get<KeyComponent>() }.single().unlocksEntityId)
            assertTrue(entities.any { entity -> entity.id == target })
            assertFalse(mapper.writeValueAsString(entryView(table, ActorId("p1"))).contains(target.raw))
            assertNull(entryView(table, ActorId("p2")).details)
        }
    }
}
