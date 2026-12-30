package ai.aetherion.rules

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
        require(selection.keys.all { it.value <= 5 })
        val cost = selection.entries.sumOf { (circle, count) -> circle.value.toLong() * count.value }
        require(cost <= budget)
        val actor = SpellSlotPool(unit.actor).recoverExactly(selection)
        return unit.copy(actor = actor, resources = unit.resources + (pool to current.copy(left = 0)))
    }
}
