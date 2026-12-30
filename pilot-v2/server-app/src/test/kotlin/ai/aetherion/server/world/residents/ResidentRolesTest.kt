package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class ResidentRolesTest : LocalRoadFixture() {
    private var job = "паромщица"
    private var legacy = false
    override val gm = StoryPort { role, context ->
        val raw = super.gm.propose(role, context)
        if (role != StoryRole.ARCHITECT || legacy) {
            raw
        } else {
            val request = trialJson.readTree(context)
            assertTrue(request.path("residentRoles").asBoolean())
            val third = if (request.has("localPassage")) "" else "мастерица"
            (trialJson.readTree(raw) as ObjectNode).put("personRole", job).put("secondRole", job).put("thirdRole", third).toString()
        }
    }

    @Test
    fun sameLocalSlotInTwoPlacesKeepsDistinctIdentitiesOnReturnAndReplay() {
        fundedSolo()
        val home = run().getValue("people")
        job = "резчица"
        depart()
        assertEquals(home, run()["people"])
        vote()
        val other = saved()
        val roles = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(run()["people"])
        assertEquals(listOf(job, job), roles.map { it.path("role").asText() })
        assertEquals(other.residents.keys().map { residentId(other.here(), it) }, roles.map { it.path("id").asText() })
        intent = "RETURN"
        destination = FIRST_PLACE
        say("Иду обратно.")
        vote()
        assertEquals(home, run()["people"])
        val images = CampaignObjects.changes(null, saved()).filter { it.kind == "RESIDENT" }
        assertEquals(5, images.map { it.key }.distinct().size)
        val byKey = images.associate { it.key to trialJson.readTree(it.state).path("role").asText() }
        assertEquals("паромщица", byKey[ResidentKey.OPENING.instance])
        assertEquals(job, byKey[residentId(other.here(), ResidentKey.OPENING)])
    }

    @Test
    fun editsReopenAndUndoWithoutReassigningOccupations() {
        val initial = send(CampaignVerb.CREATE, group).getValue("people")
        job = "смотрительница"
        send(CampaignVerb.EDIT, mapOf("premise" to "Маяк на острове"))
        assertTrue(job in run()["people"].toString())
        send(CampaignVerb.UNDO)
        assertEquals(initial, run()["people"])
        send(CampaignVerb.ACCEPT)
        assertEquals(emptyList<Any>(), saved().residents.roles?.previous)
    }

    @Test
    fun oldDraftCanBeEditedAndUndoneWithoutWritingFictitiousRoles() {
        legacy = true
        val old = send(CampaignVerb.CREATE, group).getValue("people")
        legacy = false
        send(CampaignVerb.EDIT, mapOf("premise" to "Свет на маяке"))
        assertTrue(job in run()["people"].toString())
        send(CampaignVerb.UNDO)
        assertEquals(old, run()["people"])
        assertNull(saved().residents.roles)
        assertFalse(trialJson.readTree(CampaignDelta.encodeCurrent(saved())).path("residents").has("roles"))
    }

    @Test
    fun invalidOccupationsCannotEnterTheDraftOrApplyToAnEmptySlot() {
        val source = gm.propose(StoryRole.ARCHITECT, """{"residentRoles":true}""")
        val draft = trialJson.readTree(source) as ObjectNode
        for (value in listOf(" ", "TODO", "в".repeat(81), "x\nа", "лeкарь", "три монеты за 500 зм")) {
            val invalid = draft.deepCopy().put("personRole", value)
            assertThrows(InvalidCampaignDraft::class.java, { parseCampaignDraft(group, invalid.toString()) }, value)
        }
        assertThrows(InvalidCampaignDraft::class.java) {
            parseCampaignDraft(group, draft.deepCopy().put("thirdPerson", "").put("thirdNeed", "").toString())
        }
        draft.remove("secondRole")
        assertThrows(InvalidCampaignDraft::class.java) { parseCampaignDraft(group, draft.toString()) }
    }
}
