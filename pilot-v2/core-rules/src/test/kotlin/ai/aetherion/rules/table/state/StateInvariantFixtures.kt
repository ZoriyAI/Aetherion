package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorState
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ContainerComponent
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.Hands
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Pounds
import ai.aetherion.domain.WorldEntity

internal object StateInvariantFixtures {
    val actorId = ActorId("actor-1")

    fun actor(): ActorState = ActorStateCodec.restore(actorId, HitPoints(8), HitPoints(10))

    fun equipment(id: String, hands: Int, slot: EquipSlot = EquipSlot.MAIN_HAND, equippedBy: ActorId? = null): WorldEntity = WorldEntity(
        EntityId(id),
        components = listOf(EquippableComponent(slot, Hands(hands), equippedBy)),
    )

    fun container(id: String, vararg contents: String): WorldEntity = WorldEntity(
        EntityId(id),
        components = listOf(ContainerComponent(Pounds(100.0), contents.map(::EntityId))),
    )
}
