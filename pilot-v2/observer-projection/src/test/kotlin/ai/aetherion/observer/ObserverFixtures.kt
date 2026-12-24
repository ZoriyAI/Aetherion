package ai.aetherion.observer

import ai.aetherion.domain.ActiveMagicState
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.LightEmitterComponent
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MagicStateComponent
import ai.aetherion.domain.WorldEntity

internal val alice = ActorId("alice")
internal val bob = ActorId("bob")
internal val unknown = AppearanceKey("appearance.wrapped_object")
internal val identified = AppearanceKey("appearance.identified_focus")
internal val reference = EntityRef("5cbb1127-3ed3-4d80-bc15-b44e08ad89f9")

internal fun fixtureEntity(
    knowledge: Map<ActorId, EntityKnowledge> = emptyMap(),
    visible: Set<ActorId> = setOf(alice, bob),
    owner: ActorId? = alice,
): ProjectionEntity = ProjectionEntity(
    entity = WorldEntity(
        EntityId("secret-legacy-staff-id"),
        BlueprintId("secret-staff-blueprint"),
        listOf(
            MagicStateComponent(MagicNature.CONFIRMED_YES, ActiveMagicState.ACTIVE),
            LightEmitterComponent(Feet(20), Feet(40)),
        ),
    ),
    publicRef = reference,
    publicAppearanceKey = unknown,
    identifiedAppearanceKey = identified,
    owner = owner,
    visibleTo = visible,
    hp = HitPoints(7),
    maxHp = HitPoints(12),
    armorClass = ArmorClass(16),
    knowledge = knowledge,
)
