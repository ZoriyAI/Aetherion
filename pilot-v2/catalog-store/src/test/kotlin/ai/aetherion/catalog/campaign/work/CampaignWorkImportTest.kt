package ai.aetherion.catalog

import ai.aetherion.domain.ObjectVersion
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class CampaignWorkImportTest {
    @Test
    fun `IMPORT retains personal hire recipient order and scheduled results with original unrelated operation ids`() = withWorkCampaign {
            path,
            storage,
        ->
        val objects = journeyObjects() + serviceContact() + serviceHire() + workOrder() + workResult() +
            workOrder(6, minute = 140) + workResult(6, minute = 150, status = "INTERRUPTED")
        importWork(storage, objects)
        assertEquals(
            "2",
            queryTestText(path, "SELECT count(*) FROM campaign_work_result_trail WHERE campaign_id='work-import' AND client_key='hero:p1'"),
        )
        assertEquals("130,150", queryTestText(path, "SELECT group_concat(minute) FROM campaign_work_result_trail"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    }

    @Test
    fun `IMPORT rejects source ordering overlap missing predecessor result and changed result identity atomically`() = withWorkCampaign {
            path,
            storage,
        ->
        val sources = journeyObjects() + serviceContact() + serviceHire()
        val invalid = listOf(
            journeyObjects() + workOrder() + serviceContact() + serviceHire(),
            sources + workResult() + workOrder(),
            sources + workOrder() + workOrder(6, minute = 140),
            sources + workOrder() + workResult() + workOrder(6, minute = 129),
            sources + workOrder() + workResult().copy(key = "result:${serviceOperation(5)}"),
            sources + workOrder().copy(parent = serviceKey()),
        )
        invalid.forEach { objects ->
            assertThrows(StorageFailure.Unavailable::class.java) { importWork(storage, objects) }
        }
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_identity WHERE campaign_id='work-import'"))
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_work_orders"))
    }

    @Test
    fun `unavailable recipient and resident of another site cannot receive order`() {
        withWorkCampaign { path, storage ->
            appendWork(storage, 4, listOf(journeyResident().copy(state = null)), verb = "SPEAK")
            assertThrows(StorageFailure.Unavailable::class.java) { appendWork(storage, 5, listOf(workOrder(5))) }
            assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_work_orders"))
        }
        withWorkCampaign { _, storage ->
            val other = journeyResident().copy(key = "resident:next", parent = "place:next")
            appendWork(storage, 4, listOf(other), verb = "SPEAK")
            assertThrows(StorageFailure.Unavailable::class.java) {
                appendWork(storage, 5, listOf(workOrder(5, recipient = "resident:next")))
            }
        }
    }

    @Test
    fun `local order cannot use a hire present only in another game`() = withWorkCampaign { path, storage ->
        importWork(storage, journeyObjects() + serviceContact(8) + serviceHire(9, serviceKey(8)))
        assertThrows(StorageFailure.Integrity::class.java) { appendWork(storage, 4, listOf(workOrder(hire = 9))) }
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_work_orders"))
    }
}

private fun importWork(storage: SqliteCampaignStorageAdapter, objects: List<ObjectVersion>) {
    val save = sampleSave("work-import").copy(stateVersion = 20)
    storage.transaction {
        it.save(save)
        it.appendEvent(save.campaignId, serviceEvent(20, "IMPORT", objects))
    }
}
