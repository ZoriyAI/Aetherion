package ai.aetherion.rules

import ai.aetherion.domain.DieSides

/**
 * SRD 5.2.1 p18 natural recovery: a Stable creature at zero HP regains one HP after 1d4 hours.
 * Campaign adapters own elapsed time, persistence and cancellation when damage or healing ends eligibility.
 * This policy samples the deadline once and delegates recovery to [CombatantHealth] through the ordinary
 * healing cause; it never replaces vitality or condition snapshots and consumes no action or resource.
 */
object StableRecovery {
    /**
     * Returns an absolute campaign minute after one checked d4 roll, with each hour equal to sixty minutes.
     * Rejects a negative starting minute before rolling and rejects invalid faces or arithmetic overflow.
     * The caller persists the returned deadline rather than rolling again on reload or each clock update.
     */
    fun schedule(minute: Long, dice: DicePort): Long {
        require(minute >= 0)
        val hours = dice.checked(DieSides(4)).toLong()
        return Math.addExact(minute, Math.multiplyExact(hours, 60L))
    }

    /**
     * Admits only a living Stable creature still at zero HP; the caller must establish that its deadline is due.
     * Ordinary healing clears the death track and only HP-derived unconsciousness, preserving temporary HP,
     * Prone and independent conditions. A second application fails because the creature is no longer eligible.
     */
    fun recover(unit: Combatant): Combatant {
        require(unit.actor.hp.value == 0 && unit.death.stable && !unit.death.dead)
        return unit.changeHealth(HealthChange.Heal(1))
    }
}
