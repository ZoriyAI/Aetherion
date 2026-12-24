package ai.aetherion.domain

sealed interface Component

class WeaponComponent(
    val weaponId: WeaponId,
    val diceCount: DiceCount?,
    val diceSides: DieSides?,
    val damageType: DamageType,
    val handsRequired: Hands,
    val mastery: WeaponMastery? = null,
    val ranged: Boolean = false,
    val finesse: Boolean = false,
    val light: Boolean = false,
    val normalRangeFt: Feet = Feet(5),
    val longRangeFt: Feet = normalRangeFt,
    properties: Set<WeaponProperty> = emptySet(),
    val versatileDamage: DamageDice? = null,
    val fixedDamage: Int? = null,
    val thrownRangeFt: Feet? = null,
    val longThrownRangeFt: Feet? = thrownRangeFt,
) : Component {
    val properties: Set<WeaponProperty> = buildSet { addAll(properties) }
    val damage: DamageDice? get() = diceCount?.let { DamageDice(it, requireNotNull(diceSides)) }

    init {
        require((diceCount == null) == (diceSides == null))
        require((diceCount == null) != (fixedDamage == null))
        require(fixedDamage == null || fixedDamage > 0)
        require(handsRequired.value > 0)
        require(normalRangeFt.value > 0 && longRangeFt.value >= normalRangeFt.value)
        require((thrownRangeFt == null) == (longThrownRangeFt == null))
        require(thrownRangeFt == null || thrownRangeFt.value in 1..requireNotNull(longThrownRangeFt).value)
    }

    fun copy(
        weaponId: WeaponId = this.weaponId,
        diceCount: DiceCount? = this.diceCount,
        diceSides: DieSides? = this.diceSides,
        damageType: DamageType = this.damageType,
        handsRequired: Hands = this.handsRequired,
        mastery: WeaponMastery? = this.mastery,
        ranged: Boolean = this.ranged,
        finesse: Boolean = this.finesse,
        light: Boolean = this.light,
        normalRangeFt: Feet = this.normalRangeFt,
        longRangeFt: Feet = this.longRangeFt,
        properties: Set<WeaponProperty> = this.properties,
        versatileDamage: DamageDice? = this.versatileDamage,
        fixedDamage: Int? = this.fixedDamage,
        thrownRangeFt: Feet? = this.thrownRangeFt,
        longThrownRangeFt: Feet? = this.longThrownRangeFt,
    ) = WeaponComponent(
        weaponId, diceCount, diceSides, damageType, handsRequired, mastery, ranged, finesse, light,
        normalRangeFt, longRangeFt, properties, versatileDamage, fixedDamage, thrownRangeFt, longThrownRangeFt,
    )

    private fun keyFields() = listOf(
        weaponId, damage, damageType, handsRequired, mastery, ranged, finesse, light, normalRangeFt,
        longRangeFt, properties, versatileDamage, fixedDamage, thrownRangeFt, longThrownRangeFt,
    )

    override fun equals(other: Any?): Boolean = this === other || (other is WeaponComponent && keyFields() == other.keyFields())

    override fun hashCode(): Int = keyFields().hashCode()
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
    val sourceEntityId: EntityId? = null,
)

sealed interface DomainEvent {
    data class GripChanged(val actorId: ActorId, val entityId: EntityId, val mode: GripMode) : DomainEvent
    data class EntityCreated(val entityId: EntityId) : DomainEvent
    data class Equipped(val actorId: ActorId, val entityId: EntityId) : DomainEvent
}
