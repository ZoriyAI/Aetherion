package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel

/**
 * Unspent attacks of one paid Attack action; never an unrestricted action or an opportunity attack.
 * [TurnOrder.startTurn] clears the authority on every turn change. Movement, reactions and Bonus Actions preserve it.
 */
data class AttackTurn(val owner: ActorId? = null, val remaining: Int = 0) {
    init {
        require(remaining in 0..1)
        require((owner == null) == (remaining == 0))
    }
}

/**
 * SRD 5.2.1 Extra Attack for Barbarian, Fighter, Monk, Paladin and Ranger through level 5.
 * The adapter supplies the eligible class level; other classes and NPCs supply level 1.
 * Each separately paid Attack action, including Action Surge, grants two attacks from level 5.
 * Higher Fighter attack-count improvements remain outside this level-5 contract.
 */
class ExtraAttack(level: CharacterLevel) {
    private val attacks = if (level.value >= 5) 2 else 1

    /** Pays for one chosen attack, finishing a pending Attack action before spending another action. */
    fun pay(state: CombatState, trigger: Trigger, combat: CombatEngine): CombatState {
        val actor = trigger.source
        require(trigger.target in state.fighters && state.canAttack(actor))
        if (state.hasRemainingAttack(actor)) {
            StateInvariantChecker().check(state.campaign())
            return state.copy(
                attackTurn = AttackTurn(),
                resistibleSaveVersion = null,
                version = Math.incrementExact(state.version),
            )
        }
        val paid = combat.spendNonMagicAction(state, trigger)
        return paid.copy(attackTurn = if (attacks == 2) AttackTurn(actor, 1) else AttackTurn())
    }
}

/** Attack continuation is scoped to its living, able owner and the open active turn, blocking execution during reaction pauses. */
fun CombatState.canAttack(actor: ActorId): Boolean = hasOpenActionTurn(actor) &&
    (hasRemainingAttack(actor) || canTakeNonMagicAction(actor))

private fun CombatState.hasRemainingAttack(actor: ActorId): Boolean = attackTurn.owner == actor && attackTurn.remaining > 0

/** Starting another full action ends this actor's unfinished Attack action; other actors and action pools are untouched. */
internal fun CombatState.forfeitAttack(actor: ActorId): CombatState =
    if (attackTurn.owner == actor) copy(attackTurn = AttackTurn()) else this
