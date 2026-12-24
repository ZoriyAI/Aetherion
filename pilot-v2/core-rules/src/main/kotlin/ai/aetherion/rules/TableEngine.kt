package ai.aetherion.rules

import ai.aetherion.domain.ActionEconomy
import ai.aetherion.domain.ActionId
import ai.aetherion.domain.ActionProvider
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.AttackUse
import ai.aetherion.domain.Blueprint
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CommandResult
import ai.aetherion.domain.DomainEvent
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.GripMode
import ai.aetherion.domain.LegalAction
import ai.aetherion.domain.RuleRejection
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponId
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.domain.WorldEntity

class TableEngine(private val invariants: StateInvariantChecker = StateInvariantChecker()) {
    fun spawn(state: CampaignState, blueprint: Blueprint, id: EntityId): CommandResult {
        invariants.check(state)
        if (state.entities.any { it.id == id }) return reject(state, RuleRejection.DUPLICATE_ENTITY)
        val next = CampaignState(state.actors, state.entities + blueprint.instantiate(id))
        return acceptIfLegal(state, next, DomainEvent.EntityCreated(id))
    }

    fun equip(state: CampaignState, actorId: ActorId, entityId: EntityId, equipSlot: EquipSlot? = null): CommandResult {
        invariants.check(state)
        if (state.actors.none { it.id == actorId }) return reject(state, RuleRejection.UNKNOWN_ACTOR)
        val item = state.entities.singleOrNull { it.id == entityId } ?: return reject(state, RuleRejection.UNKNOWN_ENTITY)
        val slot = item.get<EquippableComponent>() ?: return reject(state, RuleRejection.NOT_EQUIPPABLE)
        if (slot.equippedBy != null) return reject(state, RuleRejection.ALREADY_EQUIPPED)
        val equipped = equipInSlot(item, slot, actorId, equipSlot) ?: return reject(state, RuleRejection.INVALID_COMPOSITION)
        val next = CampaignState(state.actors, state.entities.map { if (it.id == entityId) equipped else it })
        return acceptIfLegal(state, next, DomainEvent.Equipped(actorId, entityId))
    }

    fun changeGrip(state: CampaignState, actor: ActorId, id: EntityId, mode: GripMode): CommandResult {
        invariants.check(state)
        val item = state.entities.singleOrNull { it.id == id } ?: return reject(state, RuleRejection.UNKNOWN_ENTITY)
        val grip = item.get<EquippableComponent>() ?: return reject(state, RuleRejection.NOT_EQUIPPABLE)
        val weapon = item.get<WeaponComponent>() ?: return reject(state, RuleRejection.INVALID_COMPOSITION)
        if (grip.equippedBy != actor || grip.slot != EquipSlot.MAIN_HAND || !WeaponGrip.versatile(weapon)) {
            return reject(state, RuleRejection.INVALID_COMPOSITION)
        }
        val updated = item.withComponent(grip.copy(handsRequired = mode.hands))
        val next = CampaignState(state.actors, state.entities.map { if (it.id == id) updated else it })
        return acceptIfLegal(state, next, DomainEvent.GripChanged(actor, id, mode))
    }

    fun strike(state: CampaignState, actor: ActorId, id: EntityId, use: AttackUse): WeaponStrike? {
        invariants.check(state)
        return state.entities.singleOrNull { it.id == id }?.let { WeaponGrip.strike(it, actor, use) }
    }

    fun actions(state: CampaignState, actorId: ActorId): List<LegalAction> {
        invariants.check(state)
        if (state.actors.none { it.id == actorId }) return emptyList()
        return state.entities.flatMap { entity ->
            val providers = entity.components.filterIsInstance<ActionProvider>()
            val wielder = entity.get<EquippableComponent>()?.equippedBy
            val weapon = entity.get<WeaponComponent>()
            val attack = if (wielder != null && weapon != null) listOf(WeaponActions(wielder, weapon.weaponId, entity.id)) else emptyList()
            (attack + providers).flatMap { it.offeredActions(actorId) }
        }
    }

    private fun equipInSlot(item: WorldEntity, equipment: EquippableComponent, actorId: ActorId, requested: EquipSlot?): WorldEntity? {
        val selected = requested ?: equipment.slot
        if (selected != equipment.slot) {
            val weapon = item.get<WeaponComponent>() ?: return null
            val handSlots = setOf(EquipSlot.MAIN_HAND, EquipSlot.OFF_HAND)
            if (selected !in handSlots || equipment.slot !in handSlots || weapon.handsRequired.value != 1) return null
        }
        return item.withComponent(equipment.copy(slot = selected, equippedBy = actorId))
    }

    private fun acceptIfLegal(before: CampaignState, next: CampaignState, event: DomainEvent): CommandResult {
        val result = CommandResult.Accepted(next, event)
        return try {
            invariants.checkTransition(before, result)
            result
        } catch (_: IllegalArgumentException) {
            reject(before, RuleRejection.INVALID_COMPOSITION)
        }
    }

    private fun reject(state: CampaignState, reason: RuleRejection): CommandResult.Rejected =
        CommandResult.Rejected(state, reason).also { invariants.checkTransition(state, it) }
}

private class WeaponActions(private val wielder: ActorId, private val weapon: WeaponId, private val source: EntityId) : ActionProvider {
    override fun offeredActions(actorId: ActorId): List<LegalAction> = if (actorId ==
        wielder
    ) {
        listOf(LegalAction(ActionId("attack"), ActionEconomy.ACTION, weaponId = weapon, sourceEntityId = source))
    } else {
        emptyList()
    }
}
