package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class CampaignServiceHistoryTest {
    @Test
    fun `exact text limits empty personal asset and maximum integer minute are retained`() = withServiceCampaign { path, storage ->
        val state = serviceImage(asset = "").replace("River guide", "x".repeat(60)).replace("Guide us for one day", "y".repeat(120))
        appendService(storage, 2, listOf(serviceContact().copy(state = state)))
        appendService(storage, 3, listOf(serviceHire().copy(state = hireImage(minute = Long.MAX_VALUE))), "CONFIRM")
        assertEquals(
            "60:120:0",
            queryTestText(path, "SELECT length(person)||':'||length(work)||':'||length(asset) FROM campaign_service_contact_trail"),
        )
        assertEquals(Long.MAX_VALUE.toString(), queryTestText(path, "SELECT minute FROM campaign_hire_trail"))
    }

    @Test
    fun `spoken contacts and confirmed hires retain exact personal provenance and daily rates after reopen`() {
        withServiceCampaign { path, storage ->
            listOf("SKILLED" to 200L, "UNTRAINED" to 20L, "FAVOR" to 0L).forEachIndexed { index, (rate, price) ->
                val contactRevision = index * 2L + 2
                appendService(storage, contactRevision, listOf(serviceContact(contactRevision, rate)))
                appendService(
                    storage,
                    contactRevision + 1,
                    listOf(serviceHire(contactRevision + 1, serviceKey(contactRevision), price)),
                    "CONFIRM",
                )
            }
            SqliteCampaignStorageAdapter(path, path.resolveSibling("other-backups")).use { reopened ->
                assertEquals(7, reopened.history(sampleSave().campaignId, -1, 7).size)
            }
            assertEquals("3", queryTestText(path, "SELECT count(*) FROM campaign_service_contacts"))
            assertEquals(
                "200,20,0",
                queryTestText(path, "SELECT group_concat(price_cp) FROM (SELECT price_cp FROM campaign_hire_trail ORDER BY revision)"),
            )
            assertEquals(
                "3",
                queryTestText(
                    path,
                    "SELECT count(*) FROM campaign_hire_trail WHERE client_key='hero:p1' AND witness_key='resident:opening'",
                ),
            )
            assertEquals("0", queryTestText(path, "SELECT count(*) FROM pragma_foreign_key_check"))
        }
    }

    @Test
    fun `contacts and hires have one immutable version including identical rewrite and tombstone`() = withServiceCampaign { path, storage ->
        val contact = serviceContact()
        val hire = serviceHire()
        appendService(storage, 2, listOf(contact))
        appendService(storage, 3, listOf(hire), "CONFIRM")
        listOf(contact, contact.copy(state = null), hire, hire.copy(state = null)).forEach {
            assertThrows(StorageFailure.Unavailable::class.java) { appendService(storage, 4, listOf(it), "CONFIRM") }
        }
        assertEquals("3", queryTestText(path, "SELECT state_version FROM campaign_saves"))
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_hires"))
    }

    @Test
    fun `only the personal client can confirm and every table seat can own a contact`() = withServiceCampaign { path, storage ->
        (1..4).forEach { seat ->
            val revision = seat * 2L
            appendService(storage, revision, listOf(serviceContact(revision, client = "hero:p$seat")), seat = "p$seat")
            val hire = serviceHire(revision + 1, serviceKey(revision))
            if (seat != 1) {
                assertThrows(StorageFailure.Unavailable::class.java) { appendService(storage, revision + 1, listOf(hire), "CONFIRM") }
            }
            appendService(storage, revision + 1, listOf(hire), "CONFIRM", "p$seat")
        }
        assertEquals("4", queryTestText(path, "SELECT count(DISTINCT client_object_pk) FROM campaign_service_contact_trail"))
        assertEquals("1", queryTestText(path, "SELECT count(*) FROM campaign_hire_trail WHERE client_key='hero:p2'"))
    }

    @Test
    fun `removed witness or client cannot originate a service contact`() {
        listOf(journeyResident(), journeyHero()).forEach { removed ->
            withServiceCampaign { path, storage ->
                appendService(storage, 2, listOf(removed.copy(state = null)))
                assertThrows(StorageFailure.Unavailable::class.java) { appendService(storage, 3, listOf(serviceContact(3))) }
                assertEquals("0", queryTestText(path, "SELECT count(*) FROM campaign_service_contacts"))
            }
        }
    }
}
