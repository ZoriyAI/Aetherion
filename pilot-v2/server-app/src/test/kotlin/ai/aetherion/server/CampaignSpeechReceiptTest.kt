package ai.aetherion.server

import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CampaignId
import ai.aetherion.rules.DicePort
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class CampaignSpeechReceiptTest : CampaignRuntimeFixture() {
    private val table = CampaignId("table")
    private val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")

    private fun store() = SqliteCampaignStorageAdapter(directory.resolve("campaign.sqlite"), directory.resolve("backups"))

    private fun play(command: CampaignCommand) {
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            store().use {
                TurnDispatcher(it, pin, gm, catalog, DicePort { error("No roll") }).dispatch(table, command)
            }
        }
        revision++
    }

    private fun start(): String {
        play(cmd(CampaignVerb.CREATE, group))
        play(cmd(CampaignVerb.ACCEPT))
        play(cmd(CampaignVerb.SHEET, sheet))
        return store().use { requireNotNull(it.gameId(table)) }
    }

    private fun request(data: Any, status: Int = 200): JsonNode {
        val args = arrayOf("--campaign", file.toString(), directory.toString())
        val envelope = trialJson.readTree(campaignResponse(args, trialJson.writeValueAsBytes(data)))
        assertEquals(status, envelope.path("status").intValue())
        return envelope.path("view")
    }

    private fun check(id: String, command: CampaignCommand) = mapOf("gameId" to id, "checkSpeech" to command)

    private fun speech() = cmd(
        CampaignVerb.SPEAK,
        mapOf("confirmed" to false, "line" to HeroLine("p1", MoveKind.QUESTION, null, "Где укрытие?")),
    )

    @Test
    fun proofIsReadOnlyBeforeAndAfterCommitAndRequiresTheExactEnvelope() {
        val id = start()
        reply = "ANSWER"
        val command = speech()
        val pending = store().use { it.load(table) }
        assertFalse(request(check(id, command)).has("speechReceived"))
        assertEquals(pending, store().use { it.load(table) })
        play(command)
        val saved = store().use { it.load(table) }
        val read = request(mapOf("gameId" to id))
        assertFalse(read.has("speechReceived"))
        val confirmed = request(check(id, command))
        assertTrue(confirmed.path("speechReceived").booleanValue())
        assertEquals(read, confirmed.deepCopy<ObjectNode>().without<JsonNode>("speechReceived"))
        val changed = command.input.deepCopy<ObjectNode>().put("confirmed", true)
        val variants = listOf(
            command.copy(operation = "f".repeat(32)),
            command.copy(expected = 0),
            command.copy(seat = "p2"),
            command.copy(input = changed),
        )
        for (variant in variants) assertEquals(read, request(check(id, variant)))
        assertEquals(saved, store().use { it.load(table) })
    }

    @Test
    fun noReceiptAcrossHandoffOrOnNewerRevisions() {
        val id = start()
        reply = "ANSWER"
        val command = speech()
        play(command)
        play(cmd(CampaignVerb.CONTINUE))
        assertFalse(request(check(id, command)).has("speechReceived"))
        play(cmd(CampaignVerb.PASS, mapOf("next" to "p2")))
        val curtain = request(check(id, command))
        assertEquals(setOf("phase", "revision", "seat"), curtain.fieldNames().asSequence().toSet())
        assertEquals("HANDOFF", curtain.path("phase").textValue())
    }

    @Test
    fun rejectsUnboundMalformedMixedAndWrongGameReadsWithoutAWrite() {
        val id = start()
        val saved = store().use { it.load(table) }
        val data = check(id, speech())
        request(data - "gameId", 400)
        request(data + ("gameId" to "0".repeat(32)), 409)
        request(data + ("verb" to "SPEAK"), 400)
        request(data + ("factPage" to 1), 400)
        request(data + ("checkSpeech" to null), 400)
        request(check(id, cmd(CampaignVerb.PASS, mapOf("next" to "p2"))), 400)
        assertEquals(saved, store().use { it.load(table) })
    }
}
