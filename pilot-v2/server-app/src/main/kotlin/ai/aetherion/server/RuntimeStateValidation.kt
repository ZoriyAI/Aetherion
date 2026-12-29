package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DeathTrack
import ai.aetherion.rules.Pool

internal object RuntimeStateValidation {
    fun check(state: ActorRuntimeState) = with(state) {
        ActorId(hero)
        ArmorClass(armorClass)
        require(maxHp > 0 && currentHp in 0..maxHp)
        HitPoints(tempHp)
        require(movementLeft.isFinite() && movementLeft >= 0)
        validateRest(this)
        validateSlots(this)
        validateConditions(this)
        validateDeath(this)
        validateUnconsciousness(this)
        validateConcentration(this)
        validateRage(this)
    }

    private fun validateRage(state: ActorRuntimeState) = with(state) {
        if (rageClock != null) {
            require(currentHp > 0 && !death.dead && concentration == null && conditions.none { it in incapacitating })
            require(resources.any { it.pool == Pool.RAGE && it.maximum == 2 && it.left < it.maximum })
        }
    }

    private fun validateRest(state: ActorRuntimeState) = with(state) {
        require(lastLongRest == null || lastLongRest >= 0)
        require(availableHitDice.size <= 2)
        availableHitDice.forEach {
            require(it in setOf(6, 8, 10, 12))
            DieSides(it)
        }
    }

    private fun validateSlots(state: ActorRuntimeState) = with(state) {
        require(slots.size <= 1 && slots.all { it.circle == 1 })
        require(slots.all { it.copy(used = 0) in permittedSlots })
        require(slots.map { it.circle }.distinct().size == slots.size)
        require(resources.map { it.pool }.distinct().size == resources.size)
        require(resources.filter { it.pool in actionPools }.all { it.maximum == 1 })
        require(resources.map { it.pool }.containsAll(actionPools))
    }

    private fun validateConditions(state: ActorRuntimeState) = with(state) {
        require(conditionInstances.distinct().size == conditionInstances.size)
        require(conditionInstances.all { it.condition in conditions })
        require(conditionInstances.count { it.condition == Condition.EXHAUSTION } <= 6)
    }

    private fun validateDeath(state: ActorRuntimeState) = with(state) {
        require(currentHp == 0 || death.track() == DeathTrack())
        if (death.dead) {
            require(currentHp == 0)
            require(Condition.UNCONSCIOUS !in conditions)
            require(!unconsciousFromHp)
        }
        require(exhaustion(this) != 6 || death.dead)
    }

    private fun validateUnconsciousness(state: ActorRuntimeState) = with(state) {
        if (unconsciousFromHp) {
            require(currentHp == 0)
            require(!death.dead)
            require(Condition.UNCONSCIOUS in conditions)
        }
        if (currentHp == 0 && !death.dead) require(conditions.containsAll(fallen))
        require(Condition.UNCONSCIOUS !in conditions || Condition.PRONE in conditions)
    }

    private fun validateConcentration(state: ActorRuntimeState) {
        val spell = state.concentration ?: return
        SpellId(spell)
        require(state.currentHp > 0 && state.conditions.none { it in incapacitating })
    }

    fun exhaustion(state: ActorRuntimeState): Int = if (Condition.EXHAUSTION in state.conditions) {
        maxOf(1, state.conditionInstances.count { it.condition == Condition.EXHAUSTION })
    } else {
        0
    }

    private val permittedSlots = listOf(
        RuntimeSlot(1, 0, 2, 0),
        RuntimeSlot(1, 0, 3, 0),
        RuntimeSlot(1, 0, 1, 1),
        RuntimeSlot(1, 0, 2, 2),
    )
    private val actionPools = setOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION)
    private val fallen = setOf(Condition.UNCONSCIOUS, Condition.PRONE)
    private val incapacitating = setOf(
        Condition.INCAPACITATED,
        Condition.PARALYZED,
        Condition.PETRIFIED,
        Condition.STUNNED,
        Condition.UNCONSCIOUS,
    )
}
