package ai.aetherion.arch

import ai.aetherion.ai.AiRecipePort
import ai.aetherion.ai.RecipeContext
import ai.aetherion.ai.RecipeResult
import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Blueprint
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.ContainerComponent
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.KeyComponent
import ai.aetherion.domain.LightEmitterComponent
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.server.BlueprintPort
import ai.aetherion.server.ItemSession
import ai.aetherion.server.JacksonCampaignSnapshotAdapter
import ai.aetherion.server.expectedCatalogHash
import ai.aetherion.skin.SkinLocale
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.CleanupMode
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest

class HistoricalSnapshotMigrationTest {
    @TempDir(cleanup = CleanupMode.NEVER)
    lateinit var directory: Path
    private val root = Path.of(System.getProperty("aetherion.root"))
    private val fixture = root.resolve("arch-tests/src/test/resources/legacy-v1-544da1c")
    private val ids = listOf("key", "container", "weapon-light").map { CampaignId("legacy-" + it) }
    private val owner = ActorId("legacy-owner")
    private val names = mapOf(
        "legacy-key" to "Historical key",
        "legacy-container" to "Historical container",
        "legacy-weapon-light" to "Plasma Torch-Baton",
    )

    @Test
    fun `actual 544da1c saves migrate with backups then restart without recipe or admission replay`() {
        val originalHash = sha256(fixture.resolve("campaigns.sqlite"))
        assertTrue(Files.readString(fixture.resolve("SHA256SUMS")).contains(originalHash + "  campaigns.sqlite"))
        val database = directory.resolve("campaigns.sqlite")
        Files.copy(fixture.resolve("campaigns.sqlite"), database)
        val expected = migrate(database)
        catalog { source ->
            SqliteCampaignStorageAdapter(database, directory.resolve("restart-backups")).use { storage ->
                val session = ItemSession(source, storage, NoLegacyReplay, NoLegacyReplay)
                ids.forEach { id ->
                    val table = session.resume(id)
                    assertEquals(expected.getValue(id), table.campaignState())
                    assertEquals(1L, table.stateVersion)
                    assertTrue(table.legalActions(ActorId("legacy-guest")).isEmpty())
                    table.present(owner, SkinLocale.EN) { assertEquals(names.getValue(id.raw), it.entities.single().displayName) }
                }
                assertEquals(0L, source.diagnostics().aliasResolutions)
            }
        }
        assertEquals(originalHash, sha256(fixture.resolve("campaigns.sqlite")), "Historical fixture must stay immutable")
    }

    private fun migrate(database: Path): Map<CampaignId, CampaignState> = catalog { source ->
        SqliteCampaignStorageAdapter(database, directory.resolve("backups")).use { storage ->
            val session = ItemSession(source, storage)
            ids.associateWith { id ->
                val original = requireNotNull(storage.load(id))
                assertEquals(1, original.saveSchemaVersion)
                val before = session.resume(id).campaignState()
                assertComponentFacts(id, before)
                assertEquals(original, storage.load(id), "Legacy resume is read only")
                val receipt = storage.migrateSave(id, listOf(session.snapshotMigration()))
                assertEquals(receipt.sha256.raw, sha256(receipt.path))
                verifyBackup(receipt.path, original)
                val upgraded = requireNotNull(storage.load(id))
                assertEquals(original.pin, upgraded.pin)
                assertEquals(original.stateVersion, upgraded.stateVersion)
                assertEquals(original.engineVersion, upgraded.engineVersion)
                assertEquals(2, upgraded.saveSchemaVersion)
                assertFalse(upgraded.payload.contains("\"recipe\""))
                val snapshot = JacksonCampaignSnapshotAdapter().decode(upgraded)
                assertEquals(source.identity.fileSha256, snapshot.catalogFileSha256)
                assertEquals(before, snapshot.state)
                before
            }
        }
    }

    private fun verifyBackup(path: Path, original: ai.aetherion.domain.CampaignSave) {
        val copy = directory.resolve("restored-" + original.campaignId.raw + ".sqlite")
        Files.copy(path, copy)
        SqliteCampaignStorageAdapter(copy, directory.resolve("restore-backups")).use { restored ->
            assertEquals(original, restored.load(original.campaignId), "Backup contains the exact pre-migration v1 row")
        }
    }

    private fun assertComponentFacts(id: CampaignId, state: CampaignState) {
        assertEquals(listOf(13, 9), state.actors.map { it.hp.value })
        val entity = state.entities.single()
        when (id.raw) {
            "legacy-key" -> assertEquals(entity.id, requireNotNull(entity.get<KeyComponent>()).unlocksEntityId)
            "legacy-container" -> {
                val container = requireNotNull(entity.get<ContainerComponent>())
                assertEquals(37.5, container.capacityLb.value)
                assertTrue(container.containedEntityIds.isEmpty())
            }
            "legacy-weapon-light" -> {
                assertNotNull(entity.get<WeaponComponent>())
                assertEquals(20, requireNotNull(entity.get<LightEmitterComponent>()).brightFt.value)
                assertEquals(40, requireNotNull(entity.get<LightEmitterComponent>()).dimFt.value)
                assertEquals(owner, requireNotNull(entity.get<EquippableComponent>()).equippedBy)
            }
        }
    }

    private fun <T> catalog(action: (SqliteCatalogAdapter) -> T): T =
        SqliteCatalogAdapter(root.resolve("data/catalog-v2.sqlite"), expectedCatalogHash()).use(action)

    private fun sha256(path: Path): String =
        MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(path)).joinToString("") { "%02x".format(it) }
}

private object NoLegacyReplay : AiRecipePort, BlueprintPort {
    override fun decode(json: String, context: RecipeContext): RecipeResult = error("Migrated saves must not decode recipes")
    override fun resolve(recipe: RecipeResult.Accepted): Blueprint = error("Migrated saves must not replay catalog admission")
}
