package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.DicePort
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class CampaignStandardArrayTest {
    private val sheet = characterInput(ClassBasis.FIGHTER).copy(
        strength = 17,
        dexterity = 14,
        constitution = 14,
        intelligence = 12,
        wisdom = 10,
        charisma = 8,
        armor = null,
        shield = false,
    )

    private fun input() = trialJson.valueToTree<ObjectNode>(sheet).also {
        it.set<JsonNode>("standardArray", trialJson.valueToTree(listOf(15, 14, 13, 12, 10, 8)))
    }

    private fun withEngine(basis: ClassBasis = ClassBasis.FIGHTER, action: (CampaignSessionV2, CampaignBattle) -> Unit) {
        val path = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        SqliteCatalogAdapter(path, expectedCatalogHash()).use { catalog ->
            val engine = CampaignBattle(catalog, DicePort { error("Sheet creation must not roll") })
            val group = Company("p1", "A separate synthetic world", listOf(hero(basis).copy(seat = "p1")))
            val initial = CampaignSessionV1.initial(group, Setting("Place", "Person", "Need", "Time", "Hook", "Weather"))
                .copy(phase = CampaignPhase.PLAY)
            action(CampaignSessionV2.upgrade(initial, engine.armorTable), engine)
        }
    }

    private fun command(node: ObjectNode) = CampaignCommand("0".repeat(32), 0, "p1", CampaignVerb.SHEET, node)

    @Test
    fun twelveActualClientDefaultPayloadsAreAcceptedByTheServer() {
        checkClientPayloads("/ready-sheets-12.json")
        checkClientPayloads("/point-buy-sheets-12.json")
    }

    private fun checkClientPayloads(resource: String) {
        val payloads = javaClass.getResourceAsStream(resource).use { trialJson.readTree(requireNotNull(it)) }
        assertEquals(ClassBasis.entries.toSet(), payloads.map { ClassBasis.valueOf(it.get("basis").textValue()) }.toSet())
        assertEquals(12, payloads.size())
        payloads.forEach { payload ->
            val basis = ClassBasis.valueOf(payload.get("basis").textValue())
            withEngine(basis) { initial, engine ->
                val saved = initial.addSheet(command(payload.get("input") as ObjectNode), engine)
                assertEquals(basis, saved.sheet(engine.armorTable).basis)
            }
        }
    }

    @Test
    fun realSheetAdmissionConsumesOnlyCommandProvenanceAndPreservesSnapshotShape() = withEngine { initial, engine ->
        val node = input()
        val before = node.deepCopy()
        val standard = initial.addSheet(command(node), engine)
        val legacy = initial.addSheet(command(trialJson.valueToTree(sheet)), engine)
        assertEquals(legacy, standard)
        val pointBuy = input().also { it.set<JsonNode>("pointBuy", it.remove("standardArray")) }
        assertEquals(standard, initial.addSheet(command(pointBuy), engine))
        assertEquals(before, node)
        val encoded = trialJson.writeValueAsString(standard)
        assertFalse(encoded.contains("standardArray"))
        assertEquals(standard, trialJson.readValue(encoded, CampaignSessionV2::class.java))
    }

    @Test
    fun nonStandardPointBuyUsesTheSameSavedSheetShape() = withEngine { initial, engine ->
        val manual = sheet.copy(strength = 17, dexterity = 16, constitution = 15, intelligence = 8, wisdom = 8)
        val node = trialJson.valueToTree<ObjectNode>(manual)
        node.set<JsonNode>("pointBuy", trialJson.valueToTree(listOf(15, 15, 15, 8, 8, 8)))
        val saved = initial.addSheet(command(node), engine)
        assertEquals(initial.addSheet(command(trialJson.valueToTree(manual)), engine), saved)
        val encoded = trialJson.writeValueAsString(saved)
        assertFalse(encoded.contains("pointBuy"))
        assertEquals(saved, trialJson.readValue(encoded, CampaignSessionV2::class.java))
    }

    @Test
    fun invalidStandardCommandsCannotCommitOrFallThroughTheLegacyPath() = withEngine { initial, engine ->
        listOf(
            input().putNull("standardArray"),
            input().put("strength", 10000),
            input().put("strength", 17.0),
            input().put("strength", "17"),
            input().put("background", "UNKNOWN"),
            input().put("strength", 16),
            input().put("unexpected", true),
        ).forEach { node ->
            assertThrows(Exception::class.java) { initial.addSheet(command(node), engine) }
            assertEquals(emptyMap<String, CharacterSheetInput>(), initial.base.sheets)
        }
    }

    @Test
    fun savedManualFinalScoresReopenWithoutReconstruction() = withEngine { initial, engine ->
        val manual = sheet.copy(strength = 18, dexterity = 16, constitution = 16)
        val saved = initial.addSheet(command(trialJson.valueToTree(manual)), engine)
        val restored = trialJson.readValue(trialJson.writeValueAsString(saved), CampaignSessionV2::class.java)
        assertEquals(manual, restored.base.sheets.getValue("p1"))
        assertEquals(saved.sheet(engine.armorTable).maximumHp, restored.sheet(engine.armorTable).maximumHp)
    }
}
