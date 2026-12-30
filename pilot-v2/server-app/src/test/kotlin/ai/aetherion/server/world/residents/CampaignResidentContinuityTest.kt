package ai.aetherion.server

import ai.aetherion.domain.CampaignId
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignResidentContinuityTest : CampaignRuntimeFixture() {
    private val old = CampaignId("old-name-collision")

    /** A v4 draft could contain distinct code points for one displayed name. Preserve both identities. */
    private fun duplicateLegacyName(): String {
        var saved = ""
        useStore { store ->
            val original = requireNotNull(store.load(base))
            val root = trialJson.readTree(original.payload) as ObjectNode
            val people = (root.required("residents") as ObjectNode).putArray("neighbours")
            listOf("Тень рек", "Тень   рек").forEach {
                people.addObject().put("person", it).put("need", "Зажечь огонь")
            }
            saved = root.toString()
            store.transaction { it.save(original.copy(campaignId = old, payload = saved), null) }
        }
        return saved
    }

    @Test
    fun earlierSaveRemainsReadableWithoutRewritingOrMergingPeople() {
        launch()
        val saved = duplicateLegacyName()
        val view = run(id = old)
        assertEquals(3, (view["people"] as List<*>).size)
        useStore { assertEquals(saved, it.load(old)?.payload) }
        assertEquals(view, run(id = old))
    }

    @Test
    fun ambiguousExistingProposalCanOnlyBeCancelled() {
        launch()
        reply = "DUEL"
        say("Вызываю Дину")
        duplicateLegacyName()
        val pending = CampaignId("old-name-proposal")
        useStore { store ->
            val original = requireNotNull(store.load(old))
            val root = trialJson.readTree(original.payload) as ObjectNode
            (root.required("residents") as ObjectNode).put("pending", "SECOND")
            store.transaction { it.save(original.copy(campaignId = pending, payload = root.toString()), null) }
        }
        val before = run(id = pending)
        assertThrows(IllegalArgumentException::class.java) { run(cmd(CampaignVerb.CONFIRM, mapOf("speed" to 30)), pending) }
        assertEquals(before, run(id = pending))
        assertEquals(null, run(cmd(CampaignVerb.CANCEL), pending)["activity"])
        assertTrue(faces.isEmpty())
    }
}
