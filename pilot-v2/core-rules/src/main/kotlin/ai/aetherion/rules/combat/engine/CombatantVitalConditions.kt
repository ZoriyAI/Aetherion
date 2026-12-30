package ai.aetherion.rules

/** Reconciles only vitality-derived unconsciousness; independent sources survive ordinary healing. */
internal fun Combatant.withVitalConditions(): Combatant {
    if (death.dead) {
        return copy(
            conditions = conditions - Condition.UNCONSCIOUS,
            conditionInstances = conditionInstances.filterNot { it.condition == Condition.UNCONSCIOUS }.toSet(),
            unconsciousFromHp = false,
        )
    }
    if (actor.hp.value == 0) {
        // Preserve an unrecorded starting cause before the HP marker hides its implicit instance.
        return copy(
            conditions = conditions + Combatant.fallen,
            conditionInstances = conditionInstances + instancesOf(Condition.UNCONSCIOUS),
            unconsciousFromHp = true,
        )
    }
    if (!unconsciousFromHp) return this
    val independent = conditionInstances.any { it.condition == Condition.UNCONSCIOUS }
    return copy(conditions = if (independent) conditions else conditions - Condition.UNCONSCIOUS, unconsciousFromHp = false)
}

/** Incapacitation and death end Rage after the admitted vitality or condition transition. */
internal fun Combatant.endIncapacitatedRage(): Combatant = if (unableToAct || death.dead) copy(rage = null) else this
