package ai.aetherion.observer

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.Feet
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.RollKind
import ai.aetherion.domain.VisiblePosition

/** Contains no saved entity ID, blueprint, components, or other actors' knowledge. */
data class ObserverEntityView internal constructor(
    val publicRef: EntityRef,
    val appearanceKey: AppearanceKey,
    val personalAlias: String?,
    val identity: IdentityKnowledge,
    val magicDetection: MagicDetection,
    val hp: HitPoints?,
    val maxHp: HitPoints?,
    val armorClass: ArmorClass?,
    val visibleLightBrightFt: Feet?,
    val visibleLightDimFt: Feet?,
    val position: VisiblePosition? = null,
    val inspection: ItemInspection? = null,
)

data class ObserverRollView internal constructor(
    val actorId: ActorId,
    val kind: RollKind,
    val dc: DifficultyClass?,
    val dcVisibility: DcVisibility,
    val total: Int?,
)

class ObserverView internal constructor(
    val actorId: ActorId,
    val stateVersion: Long,
    entities: List<ObserverEntityView>,
    rolls: List<ObserverRollView>,
) {
    val entities: List<ObserverEntityView> = immutableList(entities)
    val rolls: List<ObserverRollView> = immutableList(rolls)

    private fun keyFields() = listOf(actorId, stateVersion, entities, rolls)

    override fun equals(other: Any?): Boolean = this === other || (other is ObserverView && keyFields() == other.keyFields())

    override fun hashCode(): Int = keyFields().hashCode()
}
