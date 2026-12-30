package ai.aetherion.rules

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
    val pool = SpellSlotPool(actor)
    val level = SpellCircle(circle)
    val count = SlotCount(amount)
    val changed = if (spend) pool.spend(level, count) else pool.restoreUpTo(mapOf(level to count))
    return copy(actor = changed)
}
