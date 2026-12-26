package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.MonsterFacts
import ai.aetherion.domain.RollKind

/** Native stat block only. Neither changing form nor taking a rest grants daily uses. */
data class CreatureState(
    val facts: MonsterFacts,
    val inLair: Boolean = false,
    val resistanceSpent: Int = 0,
    val breathSpent: Boolean = false,
    val lastStart: Int = 0,
) {
    init {
        require(resistanceSpent in 0..(facts.traits.legendary?.lair ?: 0))
        require(!breathSpent || facts.traits.fireCone != null)
        require(lastStart >= 0)
    }

    val resistanceLeft: Int
        get() {
            val limit = facts.traits.legendary ?: return 0
            return ((if (inLair) limit.lair else limit.normal) - resistanceSpent).coerceAtLeast(0)
        }

    internal fun start(round: Int, dice: DicePort?): CreatureState {
        require(round > lastStart)
        val stillSpent = breathSpent && requireNotNull(dice).checked(DieSides(6)) < requireNotNull(facts.traits.fireCone).rechargeFrom
        return copy(lastStart = round, breathSpent = stillSpent)
    }

    fun afterCompletedRest() = copy(breathSpent = false)
}

internal val Combatant.canResist: Boolean
    get() = !death.dead && form == null && (creature?.resistanceLeft ?: 0) > 0

/** The same damage trigger stays pending, but its saving throw has already been rolled. */
val CombatState.awaitingResistance: Boolean
    get() = awaitingConcentration != null &&
        test?.kind == RollKind.CONCENTRATION &&
        test.trigger == awaitingConcentration &&
        !test.success

fun CombatState.resolveConcentrationResistance(actor: ActorId, expectedVersion: Long, spend: Boolean): CombatState {
    require(awaitingResistance && awaitingConcentration?.target == actor && window == null && version == expectedVersion)
    if (spend) return useLegendaryResistance(actor, expectedVersion)
    val unit = fighters.getValue(actor)
    return replace(unit.update(concentration = emptyList())).copy(
        awaitingConcentration = null,
        resistibleSaveVersion = null,
        version = Math.incrementExact(version),
    )
}

/** Explicit choice on a failed save, before resolving its consequences. */
fun CombatState.useLegendaryResistance(actor: ActorId, expectedVersion: Long): CombatState {
    require(version == expectedVersion && window == null)
    val save = requireNotNull(test)
    require(save.trigger.target == actor && !save.success)
    require(awaitingResistance || (awaitingConcentration == null && save.kind == RollKind.SAVING_THROW && resistibleSaveVersion == version))
    val unit = fighters.getValue(actor)
    val monster = requireNotNull(unit.creature)
    require(unit.canResist)
    val paid = monster.copy(resistanceSpent = monster.resistanceSpent + 1)
    return replace(unit.copy(creature = paid)).copy(
        test = save.copy(success = true),
        resistibleSaveVersion = null,
        awaitingConcentration = null,
        version = Math.incrementExact(version),
    )
}
