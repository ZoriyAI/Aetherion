package ai.aetherion.rules

import ai.aetherion.domain.ActiveMagicState
import ai.aetherion.domain.ActorState
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CommandResult
import ai.aetherion.domain.ContainerComponent
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.KeyComponent
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MagicStateComponent
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WorldEntity

class StateInvariantChecker {
    fun check(state: CampaignState) {
        val actors = state.actors.map { it.id }.toSet()
        require(actors.size == state.actors.size)
        state.actors.forEach(::checkActor)
        checkLinks(state.entities)
        state.entities.mapNotNull { it.get<MagicStateComponent>() }.forEach {
            require(it.activeEffect != ActiveMagicState.ACTIVE || it.nature == MagicNature.CONFIRMED_YES)
        }
        val equipment = state.entities.mapNotNull { validateGrip(it) }.filter { it.equippedBy != null }
        equipment.groupBy { it.equippedBy }.forEach { (wearer, items) ->
            require(wearer in actors)
            require(items.sumOf { it.handsRequired.value } <= 2)
            require(
                items.groupingBy { it.slot }.eachCount().all { (slot, count) ->
                    count <= if (slot == EquipSlot.FINGER) 2 else 1
                },
            )
        }
    }

    fun checkTransition(before: CampaignState, result: CommandResult) {
        if (result is CommandResult.Rejected) require(result.state === before)
        check(result.state)
    }

    private fun checkActor(actor: ActorState) {
        require(actor.maxHp.value > 0)
        require(actor.hp.value <= actor.maxHp.value)
        require(actor.activeConcentrations.size <= 1)
        require(actor.slots.map { it.circle }.distinct().size == actor.slots.size)
        actor.slots.forEach { require(it.used.value <= it.max.value) }
    }

    private fun validateGrip(entity: WorldEntity): EquippableComponent? {
        val item = entity.get<EquippableComponent>() ?: return null
        val handSlot = item.slot == EquipSlot.MAIN_HAND || item.slot == EquipSlot.OFF_HAND
        require(handSlot == (item.handsRequired.value > 0))
        require(item.slot != EquipSlot.OFF_HAND || item.handsRequired.value == 1)
        entity.get<WeaponComponent>()?.let {
            require(WeaponGrip.valid(it, item))
        }
        return item
    }

    private fun checkLinks(entities: List<WorldEntity>) {
        val ids = entities.map { it.id }.toSet()
        require(ids.size == entities.size)
        val parents = entities.flatMap { parent ->
            parent.get<ContainerComponent>()?.containedEntityIds.orEmpty().map { child -> child to parent.id }
        }
        val owners = parents.toMap()
        require(owners.size == parents.size)
        require(ids.containsAll(owners.keys))
        entities.forEach { entity ->
            entity.get<KeyComponent>()?.let { require(it.unlocksEntityId in ids) }
            if (entity.id in owners) require(entity.get<EquippableComponent>()?.equippedBy == null)
        }
        val checked = mutableSetOf<ai.aetherion.domain.EntityId>()
        for (child in owners.keys) {
            val path = mutableSetOf<ai.aetherion.domain.EntityId>()
            var current = child
            while (current !in checked) {
                require(path.add(current))
                current = owners[current] ?: break
            }
            checked.addAll(path)
        }
    }
}
