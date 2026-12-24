package ai.aetherion.observer

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.RollRuling
import ai.aetherion.domain.VisiblePosition
import ai.aetherion.domain.WorldEntity
import java.util.Collections

internal fun <T> immutableList(values: Collection<T>): List<T> = Collections.unmodifiableList(ArrayList(values))

internal fun <T> immutableSet(values: Set<T>): Set<T> = Collections.unmodifiableSet(LinkedHashSet(values))

/** Server-only input. Neither this class nor its entity may be serialized to a player. */
class ProjectionEntity(
    val entity: WorldEntity,
    val publicRef: EntityRef,
    val publicAppearanceKey: AppearanceKey,
    val identifiedAppearanceKey: AppearanceKey,
    val owner: ActorId? = null,
    visibleTo: Set<ActorId>,
    val hp: HitPoints? = null,
    val maxHp: HitPoints? = null,
    val armorClass: ArmorClass? = null,
    knowledge: Map<ActorId, EntityKnowledge> = emptyMap(),
    positions: Map<ActorId, VisiblePosition> = emptyMap(),
) {
    val visibleTo: Set<ActorId> = immutableSet(visibleTo)
    val knowledge: Map<ActorId, EntityKnowledge> = Collections.unmodifiableMap(LinkedHashMap(knowledge))
    val positions: Map<ActorId, VisiblePosition> = Collections.unmodifiableMap(LinkedHashMap(positions))

    init {
        require(hp == null || maxHp == null || hp.value <= maxHp.value) { "hp_exceeds_maximum" }
    }
}

/** Roll and DC disclosure are independent, explicit policies; the default denies both. */
class ProjectionRoll(
    val actorId: ActorId,
    val ruling: RollRuling,
    val total: Int? = null,
    val public: Boolean = false,
    visibleTo: Set<ActorId> = emptySet(),
    dcVisibleTo: Set<ActorId> = emptySet(),
    val dcPublic: Boolean = false,
) {
    val visibleTo: Set<ActorId> = immutableSet(visibleTo)
    val dcVisibleTo: Set<ActorId> = immutableSet(dcVisibleTo)
}

class ProjectionInput(val stateVersion: Long, entities: List<ProjectionEntity>, rolls: List<ProjectionRoll> = emptyList()) {
    val entities: List<ProjectionEntity> = immutableList(entities)
    val rolls: List<ProjectionRoll> = immutableList(rolls)

    init {
        require(stateVersion >= 0) { "state_version_must_be_nonnegative" }
        require(entities.map { it.entity.id }.distinct().size == entities.size) { "duplicate_entity_id" }
        require(entities.map { it.publicRef }.distinct().size == entities.size) { "duplicate_public_reference" }
    }
}
