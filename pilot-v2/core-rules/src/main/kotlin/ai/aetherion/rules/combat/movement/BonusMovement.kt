package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel

/** SRD 5.2.1 pp50–51, 62. These options never include scene-dependent Hide. */
enum class BonusMotion(val disengages: Boolean) {
    CUNNING_DASH(false),
    CUNNING_DISENGAGE(true),
    PATIENT_DEFENSE(true),
    PATIENT_DEFENSE_FOCUS(true),
    STEP_OF_WIND(false),
    STEP_OF_WIND_FOCUS(true),
}

/** Supply the feature's class level; ordinary Action expenditure does not limit Bonus Actions. */
class BonusMovement private constructor(private val options: List<BonusMotion>, private val focus: MonkFocus?) {
    val maximumFocus get() = focus?.maximum ?: 0
    private val bonus = Resource(Pool.BONUS_ACTION)

    fun legal(state: CombatState, actor: ActorId, baseSpeed: Double): List<BonusMotion> {
        require(baseSpeed.isFinite() && baseSpeed >= 0)
        if (!state.hasBonusTurn(actor)) return emptyList()
        val unit = state.fighters[actor] ?: return emptyList()
        if (unit.death.dead || unit.unableToAct || (unit.resources[bonus]?.left ?: 0) == 0) return emptyList()
        return options.filter { !it.spendsFocus || focus?.canSpend(unit) == true }
    }

    fun use(state: CombatState, actor: ActorId, baseSpeed: Double, option: BonusMotion): CombatState {
        require(option in legal(state, actor, baseSpeed))
        val unit = state.fighters.getValue(actor)
        val funded = if (option.spendsFocus) requireNotNull(focus).spendOne(unit) else unit
        val paid = state.replace(funded.adjust(bonus, 1, true))
        val moved = if (option.dashes) paid.grantDash(actor, baseSpeed) else paid
        val defended = if (option == BonusMotion.PATIENT_DEFENSE_FOCUS) moved.grantDodge(actor, baseSpeed) else moved
        val result = if (option == BonusMotion.STEP_OF_WIND_FOCUS) defended.doubleJump(actor) else defended
        StateInvariantChecker().check(result.campaign())
        return result.copy(resistibleSaveVersion = null, version = Math.incrementExact(state.version))
    }

    companion object {
        fun rogue(level: CharacterLevel): BonusMovement = BonusMovement(
            if (level.value < 2) emptyList() else listOf(BonusMotion.CUNNING_DASH, BonusMotion.CUNNING_DISENGAGE),
            null,
        )

        /** The Monk gains these moves with [MonkFocus]. Free variants remain legal at zero balance. */
        fun monk(level: CharacterLevel): BonusMovement {
            val focus = MonkFocus(level)
            val options = if (focus.maximum == 0) emptyList() else monkMotions
            return BonusMovement(options, focus)
        }

        private val monkMotions = listOf(
            BonusMotion.PATIENT_DEFENSE,
            BonusMotion.PATIENT_DEFENSE_FOCUS,
            BonusMotion.STEP_OF_WIND,
            BonusMotion.STEP_OF_WIND_FOCUS,
        )
    }
}

/** Paid Step of the Wind doubles distance, without providing extra movement or surviving the turn. */
fun CombatState.jumpMultiplier(actor: ActorId): Int {
    require(actor in fighters)
    return if (timedMasteries.current == actor) defensiveActions.movement[actor]?.jumpMultiplier ?: 1 else 1
}

private val BonusMotion.spendsFocus get() = this == BonusMotion.PATIENT_DEFENSE_FOCUS || this == BonusMotion.STEP_OF_WIND_FOCUS
private val BonusMotion.dashes get() = this == BonusMotion.CUNNING_DASH ||
    this == BonusMotion.STEP_OF_WIND ||
    this == BonusMotion.STEP_OF_WIND_FOCUS

private fun CombatState.hasBonusTurn(actor: ActorId): Boolean = window == null &&
    awaitingConcentration == null &&
    !awaitingResistance &&
    timedMasteries.current == actor

private fun CombatState.doubleJump(actor: ActorId): CombatState {
    val allowance = defensiveActions.movement.getValue(actor).copy(jumpMultiplier = 2)
    return copy(defensiveActions = defensiveActions.copy(movement = mapOf(actor to allowance)))
}
