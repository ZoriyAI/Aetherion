package ai.aetherion.domain

sealed interface Component

data class WeaponComponent(
    val weaponId: WeaponId,
    val diceCount: DiceCount,
    val diceSides: DieSides,
    val damageType: DamageType,
    val handsRequired: Hands,
    val mastery: WeaponMastery? = null,
    val ranged: Boolean = false,
    val finesse: Boolean = false,
    val light: Boolean = false,
    val normalRangeFt: Feet = Feet(5),
    val longRangeFt: Feet = normalRangeFt,
) : Component {
    init {
        require(handsRequired.value > 0)
        require(normalRangeFt.value > 0 && longRangeFt.value >= normalRangeFt.value)
    }
}

data class EquippableComponent(val slot: EquipSlot, val handsRequired: Hands = Hands(0), val equippedBy: ActorId? = null) : Component

data class LightEmitterComponent(val brightFt: Feet, val dimFt: Feet, val expiresAtRound: Rounds? = null) : Component

class MaterialPartsComponent(parts: Map<PartId, MaterialId>) : Component {
    val parts: Map<PartId, MaterialId> = buildMap { putAll(parts) }
    init {
        require(this.parts.isNotEmpty())
    }

    override fun equals(other: Any?): Boolean = this === other || (other is MaterialPartsComponent && parts == other.parts)

    override fun hashCode(): Int = parts.hashCode()
}

data class MagicStateComponent(
    val nature: MagicNature,
    val activeEffect: ActiveMagicState = ActiveMagicState.UNKNOWN,
    val suppressed: Boolean = false,
) : Component

class ContainerComponent(val capacityLb: Pounds, containedEntityIds: List<EntityId> = emptyList()) : Component {
    val containedEntityIds: List<EntityId> = buildList { addAll(containedEntityIds) }
    init {
        require(this.containedEntityIds.distinct().size == this.containedEntityIds.size)
    }

    private fun keyFields() = listOf(capacityLb, containedEntityIds)

    override fun equals(other: Any?): Boolean = this === other || (other is ContainerComponent && keyFields() == other.keyFields())

    override fun hashCode(): Int = keyFields().hashCode()
}

data class KeyComponent(val unlocksEntityId: EntityId) : Component

data class ConsumableComponent(val useId: ItemUseId, val charges: Charges) : Component

interface ActionProvider : Component {
    fun offeredActions(actorId: ActorId): List<LegalAction>
}

data class LegalAction(
    val actionId: ActionId,
    val economy: ActionEconomy,
    val weaponId: WeaponId? = null,
    val spellId: SpellId? = null,
    val targetEntityId: EntityId? = null,
)

sealed interface DomainEvent {
    data class EntityCreated(val entityId: EntityId) : DomainEvent
    data class Equipped(val actorId: ActorId, val entityId: EntityId) : DomainEvent
}
