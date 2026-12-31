package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Feet

/** SRD 5.2.1 p183: distraction benefits the next allied attack, until the helper's next turn starts. */
data class AttackHelp(val helper: ActorId, val target: ActorId, val side: Set<ActorId>) {
    init {
        require(side.size > 1 && helper in side && target !in side)
    }

    internal fun assists(attacker: ActorId, enemy: ActorId): Boolean = target == enemy && attacker != helper && attacker in side
}

/** The caller supplies exact allied identities. Adjacency is checked when distracting, not when the ally attacks. */
fun CombatState.canHelpAttack(helper: ActorId, enemy: ActorId, side: Set<ActorId>): Boolean {
    val source = fighters[helper] ?: return false
    val target = fighters[enemy] ?: return false
    if (!validHelpSide(helper, enemy, side)) return false
    return canTakeNonMagicAction(helper) &&
        !target.death.dead &&
        metric.within(source.point, target.point, Feet(5)) &&
        attackHelp.none { it.helper == helper && it.target == enemy }
}

private fun CombatState.validHelpSide(helper: ActorId, enemy: ActorId, side: Set<ActorId>): Boolean =
    side.size > 1 && helper in side && enemy !in side && fighters.keys.containsAll(side)

/** Takes one full non-Magic action. No ally is selected and no attack or ability roll occurs. */
fun CombatEngine.helpAttack(state: CombatState, trigger: Trigger, side: Set<ActorId>): CombatState {
    require(state.canHelpAttack(trigger.source, trigger.target, side))
    val help = AttackHelp(trigger.source, trigger.target, buildSet { addAll(side) })
    return spendNonMagicAction(state, trigger).copy(attackHelp = state.attackHelp + help)
}

/** A pending benefit only; the resolved [TestResult] retains final advantage after the attack spends this evidence. */
fun CombatState.hasAttackHelp(attacker: ActorId, enemy: ActorId): Boolean = attackHelp.any { it.assists(attacker, enemy) }

internal fun CombatState.attackHelpModifiers(trigger: Trigger): List<Modifier> =
    if (hasAttackHelp(trigger.source, trigger.target)) listOf(Modifier.Advantage) else emptyList()

/** All simultaneous distractions that apply to this next roll are spent, even on a miss or canceled advantage. */
internal fun CombatState.consumeAttackHelp(trigger: Trigger): CombatState = copy(
    attackHelp = attackHelp.filterNot { it.assists(trigger.source, trigger.target) }.toSet(),
)

internal fun CombatState.startAttackHelpTurn(actor: ActorId): CombatState = copy(
    attackHelp = attackHelp.filterNot { it.helper == actor }.toSet(),
)
