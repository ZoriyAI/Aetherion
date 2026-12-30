package ai.aetherion.arch

import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.StorageFailure
import ai.aetherion.observer.EntityKnowledge
import ai.aetherion.observer.EntityRef
import ai.aetherion.server.ItemGrant
import ai.aetherion.server.ItemSession
import ai.aetherion.server.JacksonCampaignSnapshotAdapter
import ai.aetherion.server.JacksonGrantAdapter
import ai.aetherion.server.Seat
import ai.aetherion.server.SessionRefused
import ai.aetherion.server.expectedCatalogHash
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.CleanupMode
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path

class SnapshotValidationTest {
    @TempDir(cleanup = CleanupMode.NEVER)
    lateinit var directory: Path
    private val root = Path.of(System.getProperty("aetherion.root"))
    private val id = CampaignId("saved")
    private val json = ObjectMapper()

    @Test
    fun `decoder rejects corrupt graph wrong identity unsupported version unknown fields and invalid scalar types`() {
        source { catalog, storage ->
            ItemSession(catalog, storage).create(id, grant())
            val save = requireNotNull(storage.load(id))
            val corruptions: List<(ObjectNode) -> Unit> = listOf(
                { it.put("snapshotVersion", 99) },
                { it.put("campaignId", "other") },
                { it.put("stateVersion", 999) },
                { it.put("registrySha256", "0".repeat(64)) },
                { it.put("unknown", true) },
                { it.putObject("metadata") },
                { (it.path("state").path("actors").get(0) as ObjectNode).put("hp", 99) },
                { (it.path("state").path("actors").get(0) as ObjectNode).put("hp", "3") },
                { (it.path("metadata") as ObjectNode).put("itemEntityId", "missing") },
                { (it.path("metadata") as ObjectNode).put("publicRef", "invalid") },
            )
            corruptions.forEach { change ->
                val altered = json.readTree(save.payload) as ObjectNode
                change(altered)
                assertThrows(StorageFailure.Integrity::class.java) {
                    JacksonCampaignSnapshotAdapter().decode(save.copy(payload = json.writeValueAsString(altered)))
                }
            }
            assertEquals(save, storage.load(id))
        }
    }

    @Test
    fun `legacy recipe read preserves original and explicit backed up migration produces state snapshot`() {
        source { catalog, storage ->
            val pin = CampaignCatalogPin(catalog.identity.snapshotSha256, catalog.identity.registrySha256)
            val original = CampaignSave(id, 1, "2.0-stage1", pin, 7L, JacksonGrantAdapter().encode(grant()))
            storage.save(original)
            val session = ItemSession(catalog, storage)
            val state = session.resume(id).campaignState()
            assertEquals(original, storage.load(id))
            assertThrows(StorageFailure.Integrity::class.java) { session.checkpoint(id, state, 7L) }
            val backup = storage.migrateSave(id, listOf(session.snapshotMigration()))
            assertTrue(Files.isRegularFile(backup.path))
            val migrated = requireNotNull(storage.load(id))
            assertEquals(2, migrated.saveSchemaVersion)
            assertEquals(original.pin, migrated.pin)
            assertEquals(7L, migrated.stateVersion)
            assertEquals(state, session.resume(id).campaignState())
        }
    }

    @Test
    fun `invalid checkpoint and physical catalog mismatch refuse without rewriting saved data`() {
        source { catalog, storage ->
            val session = ItemSession(catalog, storage)
            session.create(id, grant())
            val original = requireNotNull(storage.load(id))
            val refused = assertThrows(IllegalArgumentException::class.java) {
                ActorStateCodec.restore(ActorId("owner"), HitPoints(11), HitPoints(10))
            }
            assertEquals("hp must not exceed maxHp", refused.message)
            assertEquals(original, storage.load(id))
            val data = json.readTree(original.payload) as ObjectNode
            data.put("catalogFileSha256", "0".repeat(64)).put("stateVersion", 2L)
            val mismatched = original.copy(stateVersion = 2L, payload = json.writeValueAsString(data))
            storage.save(mismatched, 1L)
            val failure = assertThrows(SessionRefused::class.java) { session.resume(id) }
            assertEquals(SessionRefused.Reason.WRONG_SNAPSHOT, failure.reason)
            assertEquals(mismatched, storage.load(id))
        }
    }

    @Test
    fun `tampered vitality in saved payload refuses without rewriting the record`() {
        source { catalog, storage ->
            val session = ItemSession(catalog, storage)
            session.create(id, grant())
            val original = requireNotNull(storage.load(id))
            val data = json.readTree(original.payload) as ObjectNode
            (data.get("state").get("actors").get(0) as ObjectNode).put("hp", 11)
            val tampered = original.copy(stateVersion = 2L, payload = json.writeValueAsString(data))
            storage.save(tampered, 1L)
            assertThrows(StorageFailure.Integrity::class.java) { session.resume(id) }
            assertEquals(tampered, storage.load(id))
        }
    }

    private fun source(action: (SqliteCatalogAdapter, SqliteCampaignStorageAdapter) -> Unit) {
        SqliteCatalogAdapter(root.resolve("data/catalog-v2.sqlite"), expectedCatalogHash()).use { catalog ->
            SqliteCampaignStorageAdapter(directory.resolve("saves.sqlite"), directory.resolve("backups")).use { action(catalog, it) }
        }
    }

    private fun grant(): ItemGrant {
        val owner = ActorId("owner")
        return ItemGrant(
            owner,
            EntityRef("00000000-0000-4000-8000-000000000002"),
            listOf(Seat(owner, HitPoints(10), CharacterLevel(1), emptySet(), EntityKnowledge())),
            Files.readString(root.resolve("examples/baton.json")),
            true,
        )
    }
}
