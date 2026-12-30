package ai.aetherion.arch

import ai.aetherion.ai.DiegeticSkin
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.ContainerComponent
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Hands
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.KeyComponent
import ai.aetherion.domain.MaterialId
import ai.aetherion.domain.MaterialPartsComponent
import ai.aetherion.domain.PartId
import ai.aetherion.domain.Pounds
import ai.aetherion.domain.Sha256
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponId
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.domain.WorldEntity
import ai.aetherion.observer.EntityKnowledge
import ai.aetherion.observer.EntityRef
import ai.aetherion.server.CampaignSnapshot
import ai.aetherion.server.ItemGrant
import ai.aetherion.server.JacksonCampaignSnapshotAdapter
import ai.aetherion.server.Seat
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class SnapshotComponentsTest {
    @Test
    fun `storage contract retains fixed dice versatile thrown facts and graph links`() {
        val owner = ActorId("owner")
        val ref = EntityRef("00000000-0000-4000-8000-000000000003")
        val itemId = EntityId("item:" + ref.raw)
        val childId = EntityId("child")
        weapons().forEach { weapon ->
            val state = state(owner, itemId, childId, weapon)
            val pin = CampaignCatalogPin(Sha256("a".repeat(64)), Sha256("b".repeat(64)))
            val grant = ItemGrant(
                owner,
                ref,
                listOf(Seat(owner, HitPoints(10), CharacterLevel(1), emptySet(), EntityKnowledge())),
                "",
                false,
            )
            val skin = DiegeticSkin("Имя", "Name", "Описание", "Description", "assets/item.glb", "test-world")
            val snapshot = CampaignSnapshot(CampaignId("contract"), pin, Sha256("c".repeat(64)), 23L, state, itemId, grant, skin)
            val codec = JacksonCampaignSnapshotAdapter()
            val save = CampaignSave(snapshot.campaignId, 2, "2.0-stage1", pin, snapshot.stateVersion, codec.encode(snapshot))
            val restored = codec.decode(save)
            assertEquals(state, restored.state)
            assertEquals(skin, restored.skin)
            assertEquals(itemId, restored.itemEntityId)
            assertEquals(ref, restored.grant.publicRef)
            assertEquals(weapon, restored.state.entities.first().get<WeaponComponent>())
        }
    }
    private fun state(owner: ActorId, itemId: EntityId, childId: EntityId, weapon: WeaponComponent): CampaignState = CampaignState(
        listOf(ActorStateCodec.restore(owner, HitPoints(1), HitPoints(10))),
        listOf(
            WorldEntity(
                itemId,
                BlueprintId("persisted"),
                listOf(
                    weapon,
                    ContainerComponent(Pounds(12.5), listOf(childId)),
                    KeyComponent(childId),
                    MaterialPartsComponent(mapOf(PartId("shaft") to MaterialId("oak"))),
                ),
            ),
            WorldEntity(childId),
        ),
    )

    private fun weapons() = listOf(
        WeaponComponent(WeaponId("blowgun"), null, null, DamageType.PIERCING, Hands(1), fixedDamage = 1),
        WeaponComponent(
            WeaponId("spear"), DiceCount(1), DieSides(6), DamageType.PIERCING, Hands(1),
            properties = setOf(WeaponProperty.THROWN, WeaponProperty.VERSATILE),
            versatileDamage = DamageDice(DiceCount(1), DieSides(8)), thrownRangeFt = Feet(20), longThrownRangeFt = Feet(60),
        ),
    )
}
