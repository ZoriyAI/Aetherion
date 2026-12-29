package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DamageType

/** Own-turn ordinals: the ten-minute limit is reached at the start of startedOn + 100. */
data class RageState(val startedOn: MasteryTurn, val expiresAfter: MasteryTurn) {
    init {
        require(startedOn.value > 0 && expiresAfter.value > startedOn.value)
        require(expiresAfter.value.toLong() <= startedOn.value.toLong() + 100)
    }

    /** Outside initiative, only a completed action advances the owner's turn. */
    fun followingTurn(current: MasteryTurn): MasteryTurn? {
        require(current.value in startedOn.value..expiresAfter.value)
        if (current.value == expiresAfter.value) return null
        return current.next().takeIf { it.value.toLong() < startedOn.value.toLong() + 100 }
    }
}

/**
 * Владелец Ярости по SRD 5.2.1, с. 29: получает уровень варвара и проверенные факты экипировки.
 * [DAMAGE_BONUS] одинаков для поддерживаемых уровней 1–5; его используют показанный [damageBonus]
 * и применение урона через [rageDamageBonus]. При расширении диапазона с меняющимся бонусом
 * потребуется передавать проверенный уровень в боевую способность, а не угадывать его по запасу Ярости.
 */
class BarbarianRage(level: CharacterLevel) {
    val maximum = if (level.value < 3) 2 else 3
    val damageBonus = DAMAGE_BONUS
    private val pool = Resource(Pool.RAGE)
    private val bonus = Resource(Pool.BONUS_ACTION)

    init {
        require(level.value in 1..5)
    }

    fun uses(actor: Combatant): Counter {
        val stored = actor.resources[pool] ?: return Counter(maximum, maximum)
        require(stored.maximum == maximum)
        return stored
    }

    fun canStart(state: CombatState, actor: ActorId, heavyArmor: Boolean): Boolean {
        val unit = state.fighters[actor] ?: return false
        return !heavyArmor && state.rageActionReady(actor) && !unit.isRaging && uses(unit).left > 0
    }

    fun start(state: CombatState, actor: ActorId, heavyArmor: Boolean): CombatState {
        require(canStart(state, actor, heavyArmor))
        val unit = state.fighters.getValue(actor)
        val turn = state.timedMasteries.turnsStarted.getValue(actor)
        val funded = unit.copy(resources = unit.resources + (pool to uses(unit)))
        val paid = funded.adjust(pool, 1, true).adjust(bonus, 1, true).update(concentration = emptyList())
        return state.replace(paid.copy(rage = RageState(turn, turn.next()))).rageVersion()
    }

    fun canExtend(state: CombatState, actor: ActorId): Boolean = state.rageActionReady(actor) && state.canContinueRage(actor)

    /** Null means inactive; zero is the current own turn and one is the next own turn. */
    fun remainingOwnTurns(state: CombatState, actor: ActorId): Int? {
        val unit = state.fighters.getValue(actor)
        if (!unit.isRaging) return null
        val turn = state.timedMasteries.turnsStarted[actor]?.value ?: return null
        return (requireNotNull(unit.rage).expiresAfter.value - turn).coerceIn(0, 1)
    }

    /** A later own turn's Bonus Action; neither feature stock nor an ordinary action is spent. */
    fun extend(state: CombatState, actor: ActorId): CombatState {
        require(canExtend(state, actor))
        return state.replace(state.fighters.getValue(actor).adjust(bonus, 1, true))
            .continueRage(actor).rageVersion()
    }

    /** Authoritative expiration or equipment change to Heavy armor; not a player action grant. */
    fun end(state: CombatState, actor: ActorId): CombatState = state.replace(state.fighters.getValue(actor).copy(rage = null)).rageVersion()

    companion object {
        /** Единый бонус урона Ярости для показа и исполнения в поддерживаемом диапазоне уровней. */
        internal const val DAMAGE_BONUS = 2
    }
}

val Combatant.isRaging: Boolean get() = rage != null && !unableToAct && !death.dead

/** Проверяет допуск атаки и берёт величину у единственного владельца [BarbarianRage], не меняя состояние. */
fun Combatant.rageDamageBonus(ability: CheckAbility?, weaponOrUnarmed: Boolean): Int =
    if (isRaging && ability == CheckAbility.STR && weaponOrUnarmed) BarbarianRage.DAMAGE_BONUS else 0

internal fun Combatant.rageCheckModifiers(ability: CheckAbility?): List<Modifier> =
    if (isRaging && ability == CheckAbility.STR) listOf(Modifier.Advantage) else emptyList()

internal fun Combatant.rageResists(type: DamageType): Boolean = isRaging &&
    type in setOf(DamageType.BLUDGEONING, DamageType.PIERCING, DamageType.SLASHING)

internal fun CombatState.continueRage(actor: ActorId): CombatState {
    if (!canContinueRage(actor)) return this
    val unit = fighters.getValue(actor)
    val rage = requireNotNull(unit.rage)
    val turn = timedMasteries.turnsStarted.getValue(actor)
    return replace(unit.copy(rage = rage.copy(expiresAfter = turn.next())))
}

private fun CombatState.canContinueRage(actor: ActorId): Boolean {
    val unit = fighters[actor] ?: return false
    val rage = unit.rage ?: return false
    val turn = timedMasteries.turnsStarted[actor] ?: return false
    return unit.isRaging &&
        timedMasteries.current == actor &&
        turn.value > rage.startedOn.value &&
        rage.expiresAfter.value <= turn.value &&
        turn.value.toLong() < rage.startedOn.value.toLong() + 100
}

private fun CombatState.rageActionReady(actor: ActorId): Boolean {
    val unit = fighters[actor] ?: return false
    return window == null &&
        awaitingConcentration == null &&
        !awaitingResistance &&
        timedMasteries.current == actor &&
        !unit.unableToAct &&
        !unit.death.dead &&
        (unit.resources[Resource(Pool.BONUS_ACTION)]?.left ?: 0) > 0
}

/** TurnOrder.startTurn closes the previous own turn before opening the incoming turn. */
internal fun CombatState.advanceRageTurn(incoming: ActorId): CombatState {
    val units = fighters.mapValues { (actor, unit) ->
        val expired = unit.rage?.let { rageExpired(actor, incoming, it) } == true
        if (expired || unit.unableToAct || unit.death.dead) unit.copy(rage = null) else unit
    }
    return copy(fighters = units)
}

private fun CombatState.rageExpired(actor: ActorId, incoming: ActorId, rage: RageState): Boolean {
    val ordinal = timedMasteries.turnsStarted[actor]?.value ?: 0
    val ended = timedMasteries.current == actor && ordinal >= rage.expiresAfter.value
    val capped = incoming == actor && ordinal.toLong() + 1 >= rage.startedOn.value.toLong() + 100
    return ended || capped
}

private fun CombatState.rageVersion(): CombatState = copy(
    resistibleSaveVersion = null,
    version = Math.incrementExact(version),
)
