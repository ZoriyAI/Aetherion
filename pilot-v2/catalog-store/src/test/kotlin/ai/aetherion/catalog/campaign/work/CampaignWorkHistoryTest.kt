package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class CampaignWorkHistoryTest {
    @Test
    fun `result retains order identity and scheduled end across clock jump another command seat and reopen`() = withWorkCampaign {
            path,
            storage,
        ->
        appendWork(storage, 4, listOf(workOrder()))
        appendWork(storage, 5, listOf(workResult()), 180, "SPEAK", "p2")
        SqliteCampaignStorageAdapter(path, path.resolveSibling("other-backups")).use { reopened ->
            assertEquals(5, reopened.history(sampleSave().campaignId, -1, 5).size)
        }
        assertEquals(
            "hero:p1:resident:opening:place:origin:130:DONE",
            queryTestText(
                path,
                "SELECT client_key||':'||recipient_key||':'||place_key||':'||minute||':'||status FROM campaign_work_result_trail",
            ),
        )
        assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
    }

    @Test
    fun `one event completes several orders while completed contract accepts next work without extra hire`() = withWorkCampaign {
            path,
            storage,
        ->
        appendService(storage, 4, listOf(serviceContact(4)))
        appendService(storage, 5, listOf(serviceHire(5, serviceKey(4))), "CONFIRM")
        appendWork(storage, 6, listOf(workOrder(6)))
        appendWork(storage, 7, listOf(workOrder(7, hire = 5)))
        appendWork(storage, 8, listOf(workResult(6), workResult(7, status = "INTERRUPTED")), 200, "PASS", "p2")
        appendWork(storage, 9, listOf(workOrder(9, minute = 200, minutes = 60)), 200)
        assertEquals("2", queryTestText(path, "SELECT count(*) FROM campaign_work_results"))
        assertEquals("3", queryTestText(path, "SELECT count(*) FROM campaign_work_orders"))
        assertEquals("2", queryTestText(path, "SELECT count(*) FROM campaign_hires"))
        assertEquals("2", queryTestText(path, "SELECT count(*) FROM campaign_work_result_trail WHERE revision=8"))
    }

    @Test
    fun `no second order while predecessor lacks result even after its planned end`() = withWorkCampaign { path, storage ->
        appendWork(storage, 4, listOf(workOrder()))
        assertThrows(StorageFailure.Unavailable::class.java) {
            appendWork(storage, 5, listOf(workOrder(5, minute = 200)), 200)
        }
        assertEquals("4", queryTestText(path, "SELECT state_version FROM campaign_saves"))
    }

    @Test
    fun `work order and result reject identical rewrite changed image and tombstone`() = withWorkCampaign { path, storage ->
        val order = workOrder()
        val result = workResult()
        appendWork(storage, 4, listOf(order))
        appendWork(storage, 5, listOf(result), 130)
        listOf(order, order.copy(state = null), workOrder(minutes = 30), result, result.copy(state = null)).forEach {
            assertThrows(StorageFailure.Unavailable::class.java) { appendWork(storage, 6, listOf(it), 130) }
        }
        assertEquals("5", queryTestText(path, "SELECT state_version FROM campaign_saves"))
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_work_results"))
    }

    @Test
    fun `hero without an explicit place can confirm at its exact implicit opening place`() = withWorkCampaign(true) { path, storage ->
        appendWork(storage, 4, listOf(workOrder()))
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_work_orders"))
    }

    @Test
    fun `all supported durations and final contracted minute are accepted`() {
        listOf(1L, 10L, 30L, 60L).forEach { minutes ->
            withWorkCampaign { path, storage ->
                val start = 1560 - minutes
                appendWork(storage, 4, listOf(workOrder(minute = start, minutes = minutes)), start)
                appendWork(storage, 5, listOf(workResult(minute = 1560)), 1560)
                assertEquals("1560", queryTestText(path, "SELECT minute FROM campaign_work_result_trail"))
            }
        }
    }
}
