package ai.aetherion.domain

data class SpellSlots(val circle: SpellCircle, val used: SlotCount, val max: SlotCount)

class ActorState(
    val id: ActorId,
    val hp: HitPoints,
    val maxHp: HitPoints,
    val tempHp: HitPoints = HitPoints(0),
    activeConcentrations: List<SpellId> = emptyList(),
    slots: List<SpellSlots> = emptyList(),
) {
    val activeConcentrations = buildList { addAll(activeConcentrations) }
    val slots = buildList { addAll(slots) }

    private fun keyFields() = listOf(id, hp, maxHp, tempHp, activeConcentrations, slots)

    override fun equals(other: Any?): Boolean = this === other || (other is ActorState && keyFields() == other.keyFields())

    override fun hashCode(): Int = keyFields().hashCode()
}

class CampaignState(actors: List<ActorState>, entities: List<WorldEntity> = emptyList()) {
    val actors = buildList { addAll(actors) }
    val entities = buildList { addAll(entities) }

    private fun keyFields() = listOf(actors, entities)

    override fun equals(other: Any?): Boolean = this === other || (other is CampaignState && keyFields() == other.keyFields())

    override fun hashCode(): Int = keyFields().hashCode()
}

enum class RuleRejection { UNKNOWN_ACTOR, UNKNOWN_ENTITY, ALREADY_EQUIPPED, NOT_EQUIPPABLE, INVALID_COMPOSITION, DUPLICATE_ENTITY }

sealed interface CommandResult {
    val state: CampaignState

    data class Accepted(override val state: CampaignState, val event: DomainEvent) : CommandResult
    data class Rejected(override val state: CampaignState, val reason: RuleRejection) : CommandResult
}
