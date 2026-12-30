package ai.aetherion.catalog

import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.ObjectVersion
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files

abstract class CampaignObjectHistoryTest {
    protected abstract fun withStorage(action: (CampaignStoragePort) -> Unit)

    @Test
    fun `same basis objects keep distinct identities origins and all changed states`() = withStorage { storage ->
        val save = sampleSave().copy(stateVersion = 1)
        val first = ObjectVersion("weapon-1", "WEAPON", "weapon:dagger", null, """{"image":"held by hero-1"}""")
        val second = first.copy(key = "weapon-2", state = """{"image":"held by hero-2"}""")
        val child = first.copy(key = "weapon-derived", parent = first.key, state = """{"image":"derived initial image"}""")
        val created = historyEvent(1, "CREATE", objects = listOf(child, first, second))
        val changed = historyEvent(2, "SPEAK", objects = listOf(first.copy(state = """{"image":"changed"}""")))
        val gone = historyEvent(3, "SPEAK", objects = listOf(first.copy(state = null)))
        storage.transaction { tx ->
            tx.save(save)
            tx.appendEvent(save.campaignId, created)
            tx.save(save.copy(stateVersion = 2), 1)
            tx.appendEvent(save.campaignId, changed)
            tx.save(save.copy(stateVersion = 3), 2)
            tx.appendEvent(save.campaignId, gone)
        }
        assertEquals(listOf(created, changed, gone), storage.history(save.campaignId, -1, 3))
        assertNotEquals(first.key, second.key)
        assertEquals(
            listOf(first.state, """{"image":"changed"}""", null),
            storage.history(save.campaignId, -1, 3)
                .flatMap { it.objects }.filter { it.key == first.key }.map { it.state },
        )
    }

    @Test
    fun `identity changes missing parents cycles and missing initial images roll back`() = withStorage { storage ->
        val save = sampleSave().copy(stateVersion = 1)
        val first = ObjectVersion("first", "WEAPON", "weapon:dagger", null, """{"image":"initial"}""")
        val created = historyEvent(1, "CREATE", objects = listOf(first))
        storage.transaction {
            it.save(save)
            it.appendEvent(save.campaignId, created)
        }
        val invalidChanges = listOf(
            listOf(first.copy(kind = "ARMOR")),
            listOf(first.copy(basis = "weapon:other")),
            listOf(first.copy(parent = "missing")),
            listOf(first.copy(key = "new", parent = "missing")),
            listOf(first.copy(key = "new", state = null)),
            listOf(first.copy(key = "cycle-a", parent = "cycle-b"), first.copy(key = "cycle-b", parent = "cycle-a")),
        )
        invalidChanges.forEach { objects ->
            assertThrows(StorageFailure.Integrity::class.java) {
                storage.transaction { tx ->
                    tx.save(save.copy(stateVersion = 2), 1)
                    tx.appendEvent(save.campaignId, historyEvent(2, "SPEAK", objects = objects))
                }
            }
            assertEquals(save, storage.load(save.campaignId))
            assertEquals(listOf(created), storage.history(save.campaignId, -1, 2))
        }
    }

    @Test
    fun `stored event does not retain caller mutable object list`() = withStorage { storage ->
        val save = sampleSave().copy(stateVersion = 1)
        val obj = ObjectVersion("hero-1", "HERO", "class:fighter", null, """{"image":"initial"}""")
        val objects = mutableListOf(obj)
        storage.transaction { tx ->
            tx.save(save)
            tx.appendEvent(save.campaignId, historyEvent(1, "CREATE", objects = objects))
        }
        objects.clear()
        assertEquals(listOf(obj), storage.history(save.campaignId, -1, 1).single().objects)
    }
}

class SqliteCampaignObjectHistoryTest : CampaignObjectHistoryTest() {
    override fun withStorage(action: (CampaignStoragePort) -> Unit) {
        val retained = Files.createTempDirectory("aetherion-object-history-")
        SqliteCampaignStorageAdapter(retained.resolve("saves.sqlite"), retained.resolve("backups")).use(action)
    }
}

class FakeCampaignObjectHistoryTest : CampaignObjectHistoryTest() {
    override fun withStorage(action: (CampaignStoragePort) -> Unit) = action(FakeCampaignStorage())
}
