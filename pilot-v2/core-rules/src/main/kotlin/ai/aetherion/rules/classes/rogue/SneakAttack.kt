package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.RollKind

/**
 * Trusted server grant after checking Rogue levels and the weapon's Finesse/Ranged catalog property.
 * Allies are exact adjudicated identities, never inferred from presentation or proximity alone.
 * SRD 5.2.1 pp. 61–62; [eligible] owns admission for [HealthEffects] and [PassageEngine].
 * The server supplies the grant and player choice; damage resolution owns dice and the per-turn expenditure.
 */
data class SneakAttack(val rogueLevel: Int, val allies: Set<ActorId>) {
    init {
        require(rogueLevel in 1..20)
    }

    val dice: Int get() = (rogueLevel + 1) / 2

    /**
     * Checks readiness, then exact attack provenance and current armor, then advantage or ally support.
     * Composition short-circuits in that order, preserving [attackHits] validation before disadvantage.
     * Reads at most all allies and never rolls, spends stock or changes the snapshot. The attack is already
     * paid, so this gate does not require unused action or reaction stock and does not require the attacker's turn.
     * One shared immutable composition receives this grant's allies explicitly; no criterion captures a grant or campaign.
     */
    fun eligible(state: CombatState, trigger: Trigger): Boolean =
        sneakAttackAdmission.isSatisfiedBy(SneakAttackCandidate(state, trigger, allies))
}

/** One immutable request passed through [SneakAttack]'s ordered criteria; it does not carry a second combat snapshot. */
private data class SneakAttackCandidate(val state: CombatState, val trigger: Trigger, val allies: Set<ActorId>)

private val readyToApply = Specification<SneakAttackCandidate> { ready(it.state, it.trigger) }
private val confirmedAttack = Specification<SneakAttackCandidate> { candidate ->
    val hit = candidate.state.test?.takeIf { it.trigger == candidate.trigger && it.kind == RollKind.ATTACK }
    hit != null && candidate.state.attackHits(hit) && !hit.disadvantage
}
private val hasAdvantage = Specification<SneakAttackCandidate> { it.state.test?.advantage == true }
private val hasSupport = Specification<SneakAttackCandidate> { candidate ->
    candidate.allies.any { supports(candidate.state, candidate.trigger, it) }
}
private val sneakAttackAdmission = readyToApply.and(confirmedAttack).and(hasAdvantage.or(hasSupport))

/** Readiness remains ahead of attack validation and never grants eligibility from missing actor identities. */
private fun ready(state: CombatState, trigger: Trigger): Boolean {
    val source = state.fighters[trigger.source] ?: return false
    val target = state.fighters[trigger.target] ?: return false
    return trigger.source != trigger.target &&
        !source.unableToAct &&
        !source.death.dead &&
        !target.death.dead &&
        trigger.source !in state.sneakAttackUsed
}

/** Uses exact adjudicated ally identities and the existing distance metric; names and presentation confer no support. */
private fun supports(state: CombatState, trigger: Trigger, id: ActorId): Boolean {
    val ally = state.fighters[id] ?: return false
    val target = state.fighters.getValue(trigger.target)
    return id != trigger.source &&
        id != trigger.target &&
        !ally.death.dead &&
        !ally.unableToAct &&
        state.metric.within(ally.point, target.point, Feet(5))
}
