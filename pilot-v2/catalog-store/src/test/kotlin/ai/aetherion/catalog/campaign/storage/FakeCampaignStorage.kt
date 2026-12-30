package ai.aetherion.catalog

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.CampaignTransaction
import ai.aetherion.domain.StorageFailure
import java.util.UUID

internal class FakeCampaignStorage : CampaignStoragePort {
    private var saves = emptyMap<CampaignId, CampaignSave>()
    private var events = emptyMap<CampaignId, List<CampaignEvent>>()
    private var gameIds = emptyMap<CampaignId, String>()

    override fun gameId(id: CampaignId): String? = gameIds[id]

    override fun load(id: CampaignId): CampaignSave? = saves[id]

    override fun save(save: CampaignSave, expectedVersion: Long?) {
        val previous = saves[save.campaignId]
        if (previous == null && expectedVersion != null || previous != null && expectedVersion != previous.stateVersion) {
            throw StorageFailure.Conflict("Campaign state version conflict")
        }
        if (previous != null) validateUpdate(previous, save)
        saves = saves + (save.campaignId to save)
    }

    override fun appendEvent(id: CampaignId, event: CampaignEvent) {
        val save = load(id) ?: throw StorageFailure.Conflict("Campaign does not exist")
        val previous = events[id].orEmpty()
        validateEventOrder(save.stateVersion, previous.lastOrNull()?.revision, event)
        if (previous.any { it.operation == event.operation }) throw StorageFailure.Conflict("Repeated operation")
        val known = previous.flatMap { it.objects }.associateBy { it.key }
        validateObjectChanges(known, event.objects)
        events = events + (id to (previous + event.copy(objects = event.objects.toList())))
        if (id !in gameIds) gameIds = gameIds + (id to UUID.randomUUID().toString().replace("-", ""))
    }

    override fun history(id: CampaignId, after: Long, through: Long): List<CampaignEvent> {
        require(after >= -1 && through >= after)
        return events[id].orEmpty().filter { it.revision > after && it.revision <= through }
            .map { it.copy(objects = it.objects.toList()) }
    }

    override fun <T> transaction(action: (CampaignTransaction) -> T): T {
        val original = saves
        val originalEvents = events
        val originalIds = gameIds
        val session = FakeTransaction(this)
        try {
            return action(session)
        } catch (failure: Throwable) {
            saves = original
            events = originalEvents
            gameIds = originalIds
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

    override fun appendEvent(id: CampaignId, event: CampaignEvent) {
        check(active)
        storage.appendEvent(id, event)
    }

    override fun history(id: CampaignId, after: Long, through: Long): List<CampaignEvent> {
        check(active)
        return storage.history(id, after, through)
    }

    fun finish() {
        active = false
    }
}
