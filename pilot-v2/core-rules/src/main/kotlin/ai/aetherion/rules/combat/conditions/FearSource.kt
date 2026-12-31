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

/** SRD 5.2.1 Frightened. Each step starts at its projected position, even out of sight. */
fun CombatState.allowsWillingDirection(actor: ActorId, from: Point3, to: Point3): Boolean {
    val unit = fighters.getValue(actor)
    return unit.instancesOf(Condition.FRIGHTENED).all { instance ->
        val origin = fighters[instance.source]?.point ?: return@all false
        metric.noCloser(origin, from, to)
    }
}

internal fun CombatState.relocate(unit: Combatant): CombatState = replace(unit).copy(
    lines = lines.filterKeys { (a, b) -> a != unit.actor.id && b != unit.actor.id },
)
