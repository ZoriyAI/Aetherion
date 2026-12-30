package ai.aetherion.rules

import ai.aetherion.domain.ActorId

/** Earned damage source. Its clock lives in [RecklessAttacks], separate from the longer-lived advantage. */
enum class FirstHitRider { RAGE_DICE, }

/** Sample eligibility at declaration. Starting Rage later cannot change an already accepted attack. */
internal fun Combatant.armsFirstHit(): Boolean = firstHitRider == FirstHitRider.RAGE_DICE && isRaging

/**
 * Called only after the final hit check. Use the ability of the actual roll and require matching damage provenance.
 * A hit spends the opportunity even if the target will absorb all damage. A miss never reaches this function.
 */
internal fun CombatState.firstHitDice(actor: ActorId, test: TestResult, damage: Effect.DealDamage): Int {
    if (timedMasteries.current != actor || actor !in recklessAttacks.firstHitReady) return 0
    val attacker = fighters.getValue(actor)
    require(attacker.firstHitRider == FirstHitRider.RAGE_DICE)
    require(test.physicalAbility == damage.attackAbility.takeIf { damage.weaponOrUnarmed })
    return attacker.rageDamageBonus(test.physicalAbility, damage.weaponOrUnarmed)
}

/** An accepted hit consumes only the source's pending rider. Advantage still lasts until its next turn. */
internal fun RecklessAttacks.spendFirstHit(actor: ActorId): RecklessAttacks = copy(firstHitReady = firstHitReady - actor)
