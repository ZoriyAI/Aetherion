package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3

internal fun CombatState.fear(unit: Combatant, defender: ActorId? = null, attack: SightLine? = null): List<Modifier> {
    val seen = unit.instancesOf(Condition.FRIGHTENED).map { instance ->
        val source = requireNotNull(instance.source)
        require(source in fighters)
        val line = if (source == defender) attack else lines[unit.actor.id to source]
        requireNotNull(line) { "Adjudicate line of sight to the source of fear before rolling" }.visible
    }
    return if (true in seen) listOf(Modifier.Disadvantage) else emptyList()
}

internal fun CombatState.requireWillingStep(unit: Combatant, to: Point3) {
    for (instance in unit.instancesOf(Condition.FRIGHTENED)) {
        val origin = fighters.getValue(requireNotNull(instance.source)).point
        require(metric.feet(to, origin) >= metric.feet(unit.point, origin)) { "Willing approach to a source of fear" }
    }
}

internal fun CombatState.relocate(unit: Combatant): CombatState = replace(unit).copy(
    lines = lines.filterKeys { (a, b) -> a != unit.actor.id && b != unit.actor.id },
)
