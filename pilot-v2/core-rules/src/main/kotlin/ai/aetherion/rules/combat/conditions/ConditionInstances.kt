package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.RollKind

/** A starting condition has no recorded caster or application version. */
data class ConditionInstance(val condition: Condition, val source: ActorId?, val version: Long, val grappleRange: Feet? = null) {
    init {
        require(grappleRange == null || (condition == Condition.GRAPPLED && source != null && grappleRange.value > 0))
        require(version >= 0 && (source == null) == (version == 0L))
    }
}

internal fun CombatState.releaseBrokenGrapples(): CombatState {
    var result = this
    for (held in fighters.values) {
        if (Condition.GRAPPLED !in held.conditions) continue
        val active = held.instancesOf(Condition.GRAPPLED)
        val remaining = active.filterTo(mutableSetOf()) { hold ->
            val grappler = hold.source?.let { fighters[it] } ?: return@filterTo hold.source == null
            val range = hold.grappleRange
            !grappler.unableToAct && (range == null || metric.feet(held.point, grappler.point) <= range.value)
        }
        if (remaining.size != active.size) result = result.replace(held.changeInstances(Condition.GRAPPLED, remaining))
    }
    return result
}

internal fun Combatant.immuneTo(condition: Condition): Boolean = body?.traits?.immuneConditions?.contains(condition) == true ||
    (condition == Condition.POISONED && Condition.PETRIFIED in conditions)

// Immunity suspends the effects of an earlier application without losing its source or duration.
internal val Combatant.affectedByGrapple get() = Condition.GRAPPLED in conditions && !immuneTo(Condition.GRAPPLED)
internal val Combatant.affectedByPoison get() = Condition.POISONED in conditions && !immuneTo(Condition.POISONED)

internal fun Combatant.applyInstance(instance: ConditionInstance): Combatant {
    require(!death.dead)
    val type = instance.condition
    val active = instancesOf(type)
    require(instance !in active)
    return changeInstances(type, active + instance)
}

internal fun Combatant.endInstance(op: Effect.RemoveCondition): Combatant {
    val type = op.condition
    val active = instancesOf(type)
    val next = when {
        op.instance != null -> {
            require(op.instance in active)
            active - op.instance
        }
        type == Condition.EXHAUSTION && active.isNotEmpty() -> active - requireNotNull(active.maxByOrNull { it.version })
        else -> emptySet()
    }
    return changeInstances(type, next)
}

/** Reconciles condition sources; terminal exhaustion delegates death and zero HP to [CombatantHealth] atomically. */
private fun Combatant.changeInstances(type: Condition, next: Set<ConditionInstance>): Combatant {
    val remaining = conditionInstances.filterNot { it.condition == type }.toSet() + next
    val updated = changeCondition(type, next.isNotEmpty(), remaining)
    if (type != Condition.EXHAUSTION) return updated
    if (updated.exhaustionLevel == 6) {
        return updated.changeHealth(HealthChange.Death).copy(movementLeft = 0.0)
    }
    return if (updated.exhaustionLevel > exhaustionLevel) {
        updated.copy(movementLeft = (movementLeft - FEET_PER_LEVEL).coerceAtLeast(0.0))
    } else {
        updated
    }
}

internal fun Combatant.effectiveSpeed(speed: Double) = (speed - exhaustionLevel * FEET_PER_LEVEL).coerceAtLeast(0.0)

internal fun Combatant.testModifiers(kind: RollKind): List<Modifier> {
    val standard = modifiers.entries.sortedBy { it.key.raw }.mapNotNull { (_, value) ->
        when (value) {
            Modifier.ConcentrationAdvantage -> Modifier.Advantage.takeIf { kind == RollKind.CONCENTRATION }
            else -> value
        }
    }
    return buildList {
        addAll(standard)
        if (exhaustionLevel > 0) add(Modifier.Flat(-2 * exhaustionLevel))
        if (body?.traits?.bloodiedFrenzy == true &&
            actor.hp.value <= actor.maxHp.value / 2 &&
            kind in setOf(RollKind.ATTACK, RollKind.SAVING_THROW, RollKind.CONCENTRATION, RollKind.DEATH_SAVE)
        ) {
            add(Modifier.Advantage)
        }
    }
}

private const val FEET_PER_LEVEL = 5.0
