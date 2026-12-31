package ai.aetherion.rules

import ai.aetherion.domain.Feet

/** SRD 5.2.1 p15: any seeing, non-incapacitated enemy within five feet hinders a ranged attack. */
internal fun CombatState.rangedAttackModifiers(trigger: Trigger, attack: Effect.AttackRoll): List<Modifier> {
    val enemies = attack.rangedEnemies ?: return emptyList()
    require(trigger.source !in enemies && fighters.keys.containsAll(enemies))
    val attacker = fighters.getValue(trigger.source)
    val observed = enemies.map { enemy ->
        val observer = fighters.getValue(enemy)
        seesNearbyAttacker(observer, attacker, trigger, attack)
    }
    return if (true in observed) listOf(Modifier.Disadvantage) else emptyList()
}

private fun CombatState.seesNearbyAttacker(
    observer: Combatant,
    attacker: Combatant,
    trigger: Trigger,
    attack: Effect.AttackRoll,
): Boolean {
    if (observer.unableToAct || Condition.BLINDED in observer.conditions) return false
    if (!metric.within(observer.point, attacker.point, Feet(5))) return false
    val isTarget = observer.actor.id == trigger.target
    val line = if (isTarget) {
        attack.path
    } else {
        requireNotNull(lines[observer.actor.id to trigger.source]) {
            "Adjudicate enemy sight of the ranged attacker before rolling"
        }
    }
    val detects = if (isTarget) line.defenderDetectsInvisible else line.attackerDetectsInvisible
    return line.visible && !unseen(attacker, detects)
}
