package ai.aetherion.domain

data class SpellSlots(val circle: SpellCircle, val used: SlotCount, val max: SlotCount)

/**
 * Immutable vitality and slot facts. External reconstruction passes through [ActorStateCodec];
 * the rules module commits separately resolved health, concentration and slot changes through
 * narrow transitions whose callers are checked by the architecture gates. These transitions
 * validate representation only: they do not adjudicate healing, damage, casting or rest eligibility.
 */
class ActorState internal constructor(
    val id: ActorId,
    val hp: HitPoints,
    val maxHp: HitPoints,
    val tempHp: HitPoints = HitPoints(0),
    activeConcentrations: List<SpellId> = emptyList(),
    slots: List<SpellSlots> = emptyList(),
) {
    val activeConcentrations = buildList { addAll(activeConcentrations) }
    val slots = buildList { addAll(slots) }

    init {
        require(maxHp.value > 0) { "maxHp must be positive" }
        require(hp.value <= maxHp.value) { "hp must not exceed maxHp" }
        require(this.activeConcentrations.size <= 1) { "at most one concentration" }
        require(this.slots.map { it.circle }.toSet().size == this.slots.size) { "slot circles must be unique" }
        require(this.slots.all { it.used.value <= it.max.value }) { "used slots must not exceed max" }
    }

    /**
     * Commits the health authority's resolved values without changing slots or concentration.
     * Combatant reconciles zero-HP concentration and independent condition causes atomically;
     * call sites outside that owner are forbidden by the architecture gates.
     */
    fun withResolvedHealth(hp: HitPoints, maxHp: HitPoints, tempHp: HitPoints): ActorState =
        ActorState(id, hp, maxHp, tempHp, activeConcentrations, slots)

    /** Commits concentration resolved by Combatant, preserving every health and slot fact. */
    fun withConcentration(activeConcentrations: List<SpellId>): ActorState = ActorState(id, hp, maxHp, tempHp, activeConcentrations, slots)

    /** Commits only SpellSlotPool's resolved profile; no HP or concentration field can be supplied. */
    fun withResolvedSlots(slots: List<SpellSlots>): ActorState = ActorState(id, hp, maxHp, tempHp, activeConcentrations, slots)

    /** Reidentifies a projection while preserving temporary HP, concentration and the complete slot profile. */
    fun withId(id: ActorId): ActorState = ActorState(id, hp, maxHp, tempHp, activeConcentrations, slots)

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
