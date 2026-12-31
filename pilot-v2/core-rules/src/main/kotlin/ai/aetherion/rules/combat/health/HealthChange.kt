package ai.aetherion.rules

import ai.aetherion.domain.HitPoints

/**
 * Admitted vitality operations consumed only by [Combatant.changeHealth]. Callers supply the cause,
 * never replacement HP. [CombatantHealth] owns the SRD 5.2.1 damage, recovery and death arithmetic;
 * admission, action costs and replay identity remain with the calling rule and campaign command.
 */
internal sealed interface HealthChange {
    /** Final damage after defenses; temporary HP and the death track are adjudicated together. */
    data class Damage(val taken: Int, val critical: Boolean = false) : HealthChange

    /** Nonnegative ordinary recovery, capped by the existing maximum and forbidden after death. */
    data class Heal(val amount: Int) : HealthChange

    /** A replacement choice for a temporary pool; the existing and offered pools never stack. */
    data class Temporary(val amount: Int, val replace: Boolean) : HealthChange

    /** An adjudicated maximum adjustment, preserving current HP unless the new maximum is lower. */
    data class Maximum(val delta: Int) : HealthChange

    /** Completed long-rest eligibility is proven by [LongRest]; this supplies its normal maximum. */
    data class Rest(val normalMaximum: HitPoints) : HealthChange

    /** A checked death-save result, whose natural face and success decide recovery or death. */
    data class DeathSave(val result: TestResult) : HealthChange

    /** A successful admitted Help Medicine check; zero HP and its unconsciousness remain unchanged. */
    data class Stabilize(val result: TestResult) : HealthChange

    /** Terminal death from a separate admitted rule, such as six levels of exhaustion. */
    data object Death : HealthChange
}

/** Resolved vitality facts; [Combatant] commits them together with HP-derived conditions and concentration. */
internal data class HealthResolution(val hp: Int, val maximum: Int, val temporary: Int, val death: DeathTrack)
