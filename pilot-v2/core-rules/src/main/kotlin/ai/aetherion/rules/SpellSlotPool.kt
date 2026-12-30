package ai.aetherion.rules

import ai.aetherion.domain.ActorState
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellSlots

/**
 * Owns transitions of an existing slot profile. The caller proves timing, class and action eligibility.
 * A new immutable actor is returned only after the complete input is admitted. Command replay belongs
 * to the transaction dispatcher, so resting cannot forget a previously committed operation.
 */
internal class SpellSlotPool(private val before: ActorState) {
    private val byCircle = before.slots.associateBy { it.circle }

    init {
        require(byCircle.size == before.slots.size)
        require(before.slots.all { it.used.value <= it.max.value })
    }

    /** Reject a missing circle or an overdraw before adding, including near Int.MAX_VALUE. */
    fun spend(circle: SpellCircle, amount: SlotCount): ActorState {
        val slot = requireNotNull(byCircle[circle])
        require(amount.value in 1..(slot.max.value - slot.used.value))
        return transition { if (it.circle == circle) it.used.value + amount.value else it.used.value }
    }

    /** Player-selected recovery is all-or-nothing. No requested slot may be silently discarded. */
    fun recoverExactly(selection: Map<SpellCircle, SlotCount>): ActorState {
        require(selection.isNotEmpty())
        selection.forEach { (circle, count) -> require(count.value in 1..requireNotNull(byCircle[circle]).used.value) }
        return restoreUpTo(selection)
    }

    /** Automatic benefits can exceed the expended amount but never create a new circle or capacity. */
    fun restoreUpTo(allowance: Map<SpellCircle, SlotCount>): ActorState {
        require(byCircle.keys.containsAll(allowance.keys))
        return transition { (it.used.value - (allowance[it.circle]?.value ?: 0)).coerceAtLeast(0) }
    }

    /** Called only after a rule has established a complete recharge. */
    fun restoreAll(): ActorState = transition { 0 }

    private fun transition(used: (SpellSlots) -> Int): ActorState {
        val slots = before.slots.map { it.copy(used = SlotCount(used(it))) }
        return ActorState(before.id, before.hp, before.maxHp, before.tempHp, before.activeConcentrations, slots)
    }
}
