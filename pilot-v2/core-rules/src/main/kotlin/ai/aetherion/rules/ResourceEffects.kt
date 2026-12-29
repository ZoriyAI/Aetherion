package ai.aetherion.rules

import ai.aetherion.domain.ActorState
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle

internal fun CombatState.spendForCasting(trigger: Trigger, circle: SpellCircle): CombatState {
    require(trigger.source == trigger.target && trigger.source !in slotCasters)
    val caster = fighters.getValue(trigger.source)
    require(!caster.unableToAct && !caster.isRaging)
    val paid = caster.adjust(Resource(Pool.SPELL_SLOT, circle.value), 1, true)
    return replace(paid).copy(slotCasters = slotCasters + trigger.source)
}

internal fun Combatant.adjust(resource: Resource, amount: Int, spend: Boolean): Combatant {
    require(amount > 0)
    if (resource.pool == Pool.SPELL_SLOT) return adjustSlot(resource.circle, amount, spend)
    val before = resources.getValue(resource)
    val left = if (spend) before.left - amount else minOf(before.maximum.toLong(), before.left.toLong() + amount).toInt()
    return copy(resources = resources + (resource to before.copy(left = left)))
}

private fun Combatant.adjustSlot(circle: Int, amount: Int, spend: Boolean): Combatant {
    val slot = requireNotNull(actor.slots.singleOrNull { it.circle.value == circle })
    val used = if (spend) Math.addExact(slot.used.value, amount) else maxOf(0, slot.used.value - amount)
    require(used <= slot.max.value)
    val slots = actor.slots.map { if (it == slot) slot.copy(used = SlotCount(used)) else it }
    return copy(actor = ActorState(actor.id, actor.hp, actor.maxHp, actor.tempHp, actor.activeConcentrations, slots))
}
