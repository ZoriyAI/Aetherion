package ai.aetherion.rules

import ai.aetherion.domain.Feet

/** Effects are scoped to this roll. Advantage sources never count against each other by quantity. */
internal fun attackModifiers(attacker: Combatant, defender: Combatant, sight: SightLine, metric: DistanceMetric): List<Modifier> =
    buildList {
        val close = metric.within(attacker.point, defender.point, Feet(5))
        if (attacker.hinderedOnAttack()) add(Modifier.Disadvantage)
        if (attacker.affectedByGrapple && attacker.heldByOtherThan(defender)) {
            add(Modifier.Disadvantage)
        }
        if (defender.conditions.any { it in vulnerable }) add(Modifier.Advantage)
        if (Condition.PRONE in defender.conditions) add(if (close) Modifier.Advantage else Modifier.Disadvantage)
        if (close && defender.conditions.any { it in helpless }) add(Modifier.CriticalOnHit)
        addAll(visibilityModifiers(attacker, defender, sight))
    }

private fun Combatant.heldByOtherThan(defender: Combatant) =
    instancesOf(Condition.GRAPPLED).any { it.source != null && it.source != defender.actor.id }

private fun Combatant.hinderedOnAttack() = affectedByPoison || conditions.any { it in hindered }

private fun visibilityModifiers(attacker: Combatant, defender: Combatant, sight: SightLine): List<Modifier> = buildList {
    if (sight.obscured || unseen(attacker, sight.defenderDetectsInvisible)) add(Modifier.Advantage)
    if (sight.obscured || unseen(defender, sight.attackerDetectsInvisible)) add(Modifier.Disadvantage)
}

internal fun unseen(subject: Combatant, perceived: Boolean) = Condition.INVISIBLE in subject.conditions && !perceived

private val helpless = setOf(Condition.UNCONSCIOUS, Condition.PARALYZED)
private val hindered = setOf(Condition.PRONE, Condition.BLINDED, Condition.RESTRAINED)
private val vulnerable = helpless + setOf(Condition.BLINDED, Condition.RESTRAINED, Condition.STUNNED, Condition.PETRIFIED)
