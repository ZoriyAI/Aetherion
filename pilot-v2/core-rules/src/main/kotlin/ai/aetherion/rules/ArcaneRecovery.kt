package ai.aetherion.rules

import ai.aetherion.domain.ActorState
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle

/** SRD 5.2.1 p. 78. Supply Wizard class level, including for multiclass characters. */
class ArcaneRecovery(wizardLevel: CharacterLevel) {
    val budget = (wizardLevel.value + 1) / 2
    private val pool = Resource(Pool.ARCANE_RECOVERY)

    fun uses(unit: Combatant): Counter {
        val stored = unit.resources[pool] ?: return Counter(1, 1)
        require(stored.maximum == 1)
        return stored
    }

    /** Select expended ordinary spell slots after a completed short rest. */
    fun recover(rest: ShortRest, unit: Combatant, selection: Map<SpellCircle, SlotCount>): Combatant {
        rest.requireOwner(unit)
        val current = uses(unit)
        require(current.left == 1 && selection.isNotEmpty())
        val slots = unit.actor.slots
        require(slots.map { it.circle }.distinct().size == slots.size)
        require(slots.all { it.used.value <= it.max.value })
        require(
            selection.all { (circle, count) ->
                circle.value <= 5 &&
                    count.value > 0 &&
                    count.value <= (slots.singleOrNull { it.circle == circle }?.used?.value ?: 0)
            },
        )
        val cost = selection.entries.sumOf { (circle, count) -> circle.value.toLong() * count.value }
        require(cost <= budget)
        val recovered = slots.map { slot ->
            val count = selection[slot.circle]?.value ?: 0
            slot.copy(used = SlotCount(slot.used.value - count))
        }
        val before = unit.actor
        val actor = ActorState(before.id, before.hp, before.maxHp, before.tempHp, before.activeConcentrations, recovered)
        return unit.copy(actor = actor, resources = unit.resources + (pool to current.copy(left = 0)))
    }
}
