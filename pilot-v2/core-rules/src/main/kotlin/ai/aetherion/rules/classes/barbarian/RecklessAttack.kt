package ai.aetherion.rules

import ai.aetherion.domain.ActorId

/** First-attack choice and active benefit are retained until each actor starts its next own turn. */
data class RecklessAttacks(
    val attacksMade: Set<ActorId> = emptySet(),
    val active: Set<ActorId> = emptySet(),
    val firstHitReady: Set<ActorId> = emptySet(),
) {
    init {
        require(attacksMade.containsAll(active))
        require(active.containsAll(firstHitReady))
    }
}

/** Structural availability only. The trusted caller checks Barbarian class level 2 or higher. */
fun CombatState.canDeclareReckless(actor: ActorId): Boolean {
    val unit = fighters[actor] ?: return false
    return timedMasteries.current == actor &&
        actor !in recklessAttacks.attacksMade &&
        !unit.unableToAct &&
        !unit.death.dead &&
        window == null &&
        awaitingConcentration == null &&
        !awaitingResistance
}

fun CombatState.isReckless(actor: ActorId): Boolean = actor in recklessAttacks.active

internal fun CombatState.startRecklessTurn(actor: ActorId): CombatState = copy(
    recklessAttacks = RecklessAttacks(
        recklessAttacks.attacksMade - actor,
        recklessAttacks.active - actor,
        recklessAttacks.firstHitReady - actor,
    ),
)

/** All first own-turn attacks consume the declaration window, including Dexterity and spell attacks. */
internal fun CombatState.recordRecklessAttack(actor: ActorId, declare: Boolean, firstHitEnabled: Boolean = true): CombatState {
    require(!declare || canDeclareReckless(actor))
    if (timedMasteries.current != actor) return this
    val active = if (declare) recklessAttacks.active + actor else recklessAttacks.active
    val ready = recklessAttacks.firstHitReady
    val arm = declare && firstHitEnabled && fighters.getValue(actor).armsFirstHit()
    return copy(recklessAttacks = RecklessAttacks(recklessAttacks.attacksMade + actor, active, if (arm) ready + actor else ready))
}

internal fun CombatState.recklessAttackModifiers(trigger: Trigger, ability: CheckAbility?): List<Modifier> {
    val strength = ability == CheckAbility.STR && isReckless(trigger.source)
    return if (strength || isReckless(trigger.target)) listOf(Modifier.Advantage) else emptyList()
}
