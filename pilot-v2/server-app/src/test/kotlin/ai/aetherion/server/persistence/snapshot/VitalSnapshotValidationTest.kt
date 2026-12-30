package ai.aetherion.server

import ai.aetherion.ai.DiegeticSkin
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Sha256
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.SpellSlots
import ai.aetherion.domain.StorageFailure
import ai.aetherion.domain.WorldEntity
import ai.aetherion.observer.EntityKnowledge
import ai.aetherion.observer.EntityRef
import com.fasterxml.jackson.databind.node.ArrayNode
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class VitalSnapshotValidationTest {
    private val codec = JacksonCampaignSnapshotAdapter()

    @Test
    fun `snapshot decoder rejects tampered vitals concentrations and every slot circle`() {
        val snapshot = snapshot()
        val original = CampaignSave(
            snapshot.campaignId,
            2,
            "2.0-stage1",
            snapshot.pin,
            snapshot.stateVersion,
            codec.encode(snapshot),
        )
        assertEquals(snapshot.state, codec.decode(original).state)
        for ((name, corrupt) in corruptions()) {
            val altered = snapshotJson.readTree(original.payload) as ObjectNode
            corrupt(altered.required("state").required("actors")[0] as ObjectNode)
            val tampered = original.copy(payload = snapshotJson.writeValueAsString(altered))
            assertThrows(StorageFailure.Integrity::class.java, { codec.decode(tampered) }, name)
            assertEquals(snapshot.state, codec.decode(original).state, name)
        }
        assertEquals(HitPoints(5), snapshot.state.actors.single().tempHp)
        assertEquals(listOf(SpellId("spell:bless")), snapshot.state.actors.single().activeConcentrations)
        assertEquals(listOf(2, 1), snapshot.state.actors.single().slots.map { it.used.value })
    }

    private fun corruptions(): List<Pair<String, (ObjectNode) -> Unit>> = listOf(
        "hp exceeds maximum" to { it.put("hp", 21) },
        "zero maximum" to { it.put("maxHp", 0) },
        "negative hp" to { it.put("hp", -1) },
        "negative temporary hp" to { it.put("tempHp", -1) },
        "multiple concentrations" to { (it.required("activeConcentrations") as ArrayNode).add("spell:hex") },
        "duplicate concentration" to { (it.required("activeConcentrations") as ArrayNode).add("spell:bless") },
        "duplicate slot circle" to { (it.required("slots")[1] as ObjectNode).put("circle", 1) },
        "overspent first circle" to { (it.required("slots")[0] as ObjectNode).put("used", 5) },
        "overspent adjacent circle" to { (it.required("slots")[1] as ObjectNode).put("used", 3) },
    )

    private fun snapshot(): CampaignSnapshot {
        val owner = ActorId("snapshot-owner")
        val ref = EntityRef("00000000-0000-4000-8000-000000000027")
        val item = EntityId("item:" + ref.raw)
        val actor = ActorStateCodec.restore(
            owner,
            HitPoints(14),
            HitPoints(20),
            HitPoints(5),
            listOf(SpellId("spell:bless")),
            listOf(
                SpellSlots(SpellCircle(1), SlotCount(2), SlotCount(4)),
                SpellSlots(SpellCircle(2), SlotCount(1), SlotCount(2)),
            ),
        )
        val grant = ItemGrant(
            owner,
            ref,
            listOf(Seat(owner, HitPoints(20), CharacterLevel(3), emptySet(), EntityKnowledge())),
            "",
            false,
        )
        return CampaignSnapshot(
            CampaignId("vital-snapshot"),
            CampaignCatalogPin(Sha256("a".repeat(64)), Sha256("b".repeat(64))),
            Sha256("c".repeat(64)),
            7L,
            CampaignState(listOf(actor), listOf(WorldEntity(item))),
            item,
            grant,
            DiegeticSkin("Предмет", "Item", "Описание", "Description", "assets/item.glb", "test-world"),
        )
    }
}
