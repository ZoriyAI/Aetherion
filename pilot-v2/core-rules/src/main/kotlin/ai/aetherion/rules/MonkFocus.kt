package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel

/**
 * SRD 5.2.1 pp. 50–51. [MonkStrikes] and [BonusMovement] draw from the same actor's Focus.
 * Supply the Monk class level. The actor owns the balance, so this rule stays stateless across turns.
 * Level advancement and the character sheet use [maximum] even when no move has been attempted.
 */
class MonkFocus(level: CharacterLevel) {
    val maximum = if (level.value >= 2) level.value else 0

    internal fun canSpend(unit: Combatant): Boolean = maximum > 0 && counter(unit).left > 0

    /** Materialize the implicit full pool only on payment. A saved zero remains exhausted. */
    internal fun spendOne(unit: Combatant): Combatant {
        val uses = counter(unit)
        require(uses.left > 0)
        return unit.copy(resources = unit.resources + (resource to uses)).adjust(resource, 1, true)
    }

    private fun counter(unit: Combatant): Counter {
        val stored = unit.resources[resource] ?: return Counter(maximum, maximum)
        require(stored.maximum == maximum)
        return stored
    }

    private companion object {
        val resource = Resource(Pool.FOCUS)
    }
}
