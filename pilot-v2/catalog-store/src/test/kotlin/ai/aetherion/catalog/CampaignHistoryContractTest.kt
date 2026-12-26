package ai.aetherion.catalog

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.ObjectVersion
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files

internal fun historyEvent(
    revision: Long,
    verb: String,
    operation: String = "operation-$revision",
    objects: List<ObjectVersion> = emptyList(),
) = CampaignEvent(revision, operation, "p1", verb, """{"verifiedInput":$revision}""", """{"exactDelta":$revision}""", objects)

abstract class CampaignHistoryContractTest {
    protected abstract fun withStorage(action: (CampaignStoragePort) -> Unit)

    @Test
    fun `history preserves ordered exact revisions and isolates same keys in forked campaigns`() = withStorage { storage ->
        val first = sampleSave("left").copy(stateVersion = 1)
        val second = first.copy(campaignId = CampaignId("right"))
        val obj = ObjectVersion("weapon-1", "WEAPON", "weapon:dagger", null, """{"image":"initial"}""")
        val created = historyEvent(1, "CREATE", objects = listOf(obj))
        storage.transaction { tx ->
            tx.save(first)
            tx.appendEvent(first.campaignId, created)
            tx.save(second)
            tx.appendEvent(second.campaignId, created)
        }
        val changed = historyEvent(2, "SPEAK", objects = listOf(obj.copy(state = """{"image":"changed"}""")))
        storage.transaction { tx ->
            tx.save(first.copy(stateVersion = 2, payload = "changed"), 1)
            tx.appendEvent(first.campaignId, changed)
            assertEquals(listOf(created, changed), tx.history(first.campaignId, -1, 2))
        }
        assertEquals(listOf(changed), storage.history(first.campaignId, 1, 2))
        assertEquals(emptyList<CampaignEvent>(), storage.history(first.campaignId, 2, 2))
        assertEquals(listOf(created), storage.history(second.campaignId, -1, Long.MAX_VALUE))
        assertEquals(emptyList<CampaignEvent>(), storage.history(CampaignId("absent"), -1, 0))
    }

    @Test
    fun `legacy import starts at available zero revision before next update`() = withStorage { storage ->
        val original = sampleSave()
        storage.save(original)
        val imported = historyEvent(0, "IMPORT")
        val changed = historyEvent(1, "EDIT")
        storage.transaction { tx ->
            tx.appendEvent(original.campaignId, imported)
            tx.save(original.copy(stateVersion = 1), 0)
            tx.appendEvent(original.campaignId, changed)
        }
        assertEquals(listOf(imported, changed), storage.history(original.campaignId, -1, 1))
        assertEquals(listOf(changed), storage.history(original.campaignId, 0, 1))
    }

    @Test
    fun `failed append rolls back changed snapshot and all history`() = withStorage { storage ->
        val original = sampleSave().copy(stateVersion = 1)
        val created = historyEvent(1, "CREATE")
        storage.transaction {
            it.save(original)
            it.appendEvent(original.campaignId, created)
        }
        val changed = original.copy(stateVersion = 2, payload = "must roll back")
        assertThrows(StorageFailure.Conflict::class.java) {
            storage.transaction { tx ->
                tx.save(changed, 1)
                tx.appendEvent(original.campaignId, historyEvent(2, "SPEAK", created.operation))
            }
        }
        assertEquals(original, storage.load(original.campaignId))
        assertEquals(listOf(created), storage.history(original.campaignId, -1, 3))
        assertThrows(IllegalArgumentException::class.java) {
            storage.transaction { tx ->
                tx.save(changed, 1)
                tx.appendEvent(original.campaignId, historyEvent(2, "SPEAK"))
                throw IllegalArgumentException("after append")
            }
        }
        assertEquals(original, storage.load(original.campaignId))
        assertEquals(listOf(created), storage.history(original.campaignId, -1, 3))
    }

    @Test
    fun `new campaign rollback removes snapshot event and object identity together`() = withStorage { storage ->
        val original = sampleSave().copy(stateVersion = 1)
        assertThrows(IllegalArgumentException::class.java) {
            storage.transaction { tx ->
                tx.save(original)
                tx.appendEvent(original.campaignId, historyEvent(1, "CREATE"))
                throw IllegalArgumentException("abort")
            }
        }
        assertNull(storage.load(original.campaignId))
        assertEquals(emptyList<CampaignEvent>(), storage.history(original.campaignId, -1, 1))
    }

    @Test
    fun `initial history gaps replacement and stale appends are rejected`() = withStorage { storage ->
        val original = sampleSave().copy(stateVersion = 4)
        storage.save(original)
        assertThrows(StorageFailure.Conflict::class.java) { storage.appendEvent(original.campaignId, historyEvent(4, "CREATE")) }
        val imported = historyEvent(4, "IMPORT")
        storage.appendEvent(original.campaignId, imported)
        assertThrows(StorageFailure.Conflict::class.java) { storage.appendEvent(original.campaignId, imported) }
        assertThrows(StorageFailure.Conflict::class.java) { storage.appendEvent(original.campaignId, historyEvent(6, "SPEAK")) }
        assertThrows(StorageFailure.Conflict::class.java) {
            storage.transaction { tx ->
                tx.save(original.copy(stateVersion = 5), 4)
                tx.appendEvent(original.campaignId, historyEvent(5, "IMPORT"))
            }
        }
        val escaped = storage.transaction { it }
        assertThrows(IllegalStateException::class.java) { escaped.appendEvent(original.campaignId, imported) }
        assertThrows(IllegalStateException::class.java) { escaped.history(original.campaignId, -1, 4) }
    }
}

class SqliteCampaignHistoryContractTest : CampaignHistoryContractTest() {
    override fun withStorage(action: (CampaignStoragePort) -> Unit) {
        val retained = Files.createTempDirectory("aetherion-history-contract-")
        SqliteCampaignStorageAdapter(retained.resolve("saves.sqlite"), retained.resolve("backups")).use(action)
    }
}

class FakeCampaignHistoryContractTest : CampaignHistoryContractTest() {
    override fun withStorage(action: (CampaignStoragePort) -> Unit) = action(FakeCampaignStorage())
}
