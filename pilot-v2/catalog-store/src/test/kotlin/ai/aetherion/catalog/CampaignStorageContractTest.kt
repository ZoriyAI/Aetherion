package ai.aetherion.catalog

import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.CampaignTransaction
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files

internal fun sampleSave(id: String = "contract-campaign"): CampaignSave = CampaignSave(
    CampaignId(id),
    1,
    "2.0.0-alpha.1",
    CampaignCatalogPin(referenceCatalogHash, referenceCatalogHash),
    0,
    "{\"pendingRoll\":true,\"rollIndex\":7}",
)

abstract class CampaignStorageContractTest {
    protected abstract fun withStorage(action: (CampaignStoragePort) -> Unit)

    @Test
    fun `create update and conflict preserve exact state`() = withStorage { storage ->
        val original = sampleSave()
        assertNull(storage.load(original.campaignId))
        storage.save(original)
        assertEquals(original, storage.load(original.campaignId))
        val changed = original.copy(stateVersion = 1, payload = "{\"rollIndex\":8}")
        storage.save(changed, 0)
        assertEquals(changed, storage.load(original.campaignId))
        assertThrows(StorageFailure.Conflict::class.java) { storage.save(changed, 0) }
        assertThrows(StorageFailure.Conflict::class.java) { storage.save(original) }
        assertEquals(changed, storage.load(original.campaignId))
    }

    @Test
    fun `pins and schema cannot change in ordinary saves`() = withStorage { storage ->
        val original = sampleSave()
        storage.save(original)
        val changed = original.copy(stateVersion = 1, saveSchemaVersion = 2)
        assertThrows(StorageFailure.Integrity::class.java) { storage.save(changed, 0) }
        assertEquals(original, storage.load(original.campaignId))
    }

    @Test
    fun `transaction rollback preserves both records and retained session cannot escape`() = withStorage { storage ->
        val original = sampleSave()
        assertThrows(IllegalArgumentException::class.java) {
            storage.transaction {
                it.save(original)
                it.save(sampleSave("second"))
                throw IllegalArgumentException("abort")
            }
        }
        assertNull(storage.load(original.campaignId))
        assertNull(storage.load(CampaignId("second")))
        val escaped = storage.transaction { it }
        assertThrows(IllegalStateException::class.java) { escaped.save(original) }
    }
}

class SqliteCampaignStorageContractTest : CampaignStorageContractTest() {
    override fun withStorage(action: (CampaignStoragePort) -> Unit) {
        val retained = Files.createTempDirectory("aetherion-saves-contract-")
        SqliteCampaignStorageAdapter(retained.resolve("saves.sqlite"), retained.resolve("backups")).use(action)
    }
}

class FakeCampaignStorageContractTest : CampaignStorageContractTest() {
    override fun withStorage(action: (CampaignStoragePort) -> Unit) = action(FakeCampaignStorage())
}

internal class FakeCampaignStorage : CampaignStoragePort {
    private var saves = emptyMap<CampaignId, CampaignSave>()

    override fun load(id: CampaignId): CampaignSave? = saves[id]

    override fun save(save: CampaignSave, expectedVersion: Long?) {
        val previous = saves[save.campaignId]
        if (previous == null && expectedVersion != null || previous != null && expectedVersion != previous.stateVersion) {
            throw StorageFailure.Conflict("Campaign state version conflict")
        }
        if (previous != null) validateUpdate(previous, save)
        saves = saves + (save.campaignId to save)
    }

    override fun <T> transaction(action: (CampaignTransaction) -> T): T {
        val original = saves
        val session = FakeTransaction(this)
        try {
            return action(session)
        } catch (failure: Throwable) {
            saves = original
            throw failure
        } finally {
            session.finish()
        }
    }

    private fun validateUpdate(previous: CampaignSave, save: CampaignSave) {
        if (save.stateVersion != previous.stateVersion + 1) throw StorageFailure.Conflict("Version must advance")
        if (previous.pin != save.pin || previous.saveSchemaVersion != save.saveSchemaVersion) {
            throw StorageFailure.Integrity("Protected pin or schema")
        }
    }
}

private class FakeTransaction(private val storage: FakeCampaignStorage) : CampaignTransaction {
    private var active = true

    override fun load(id: CampaignId): CampaignSave? {
        check(active)
        return storage.load(id)
    }

    override fun save(save: CampaignSave, expectedVersion: Long?) {
        check(active)
        storage.save(save, expectedVersion)
    }

    fun finish() {
        active = false
    }
}
