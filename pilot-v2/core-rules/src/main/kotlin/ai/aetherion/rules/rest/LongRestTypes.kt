package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle

@JvmInline
value class RestMinute(val value: Long) {
    init {
        require(value >= 0)
    }
    fun after(duration: RestMinutes) = RestMinute(Math.addExact(value, duration.value.toLong()))
}

@JvmInline
value class RestMinutes(val value: Int) {
    init {
        require(value > 0)
    }
}

enum class LongRestActivity { SLEEP, LIGHT_ACTIVITY }
enum class LongRestInterruption { INITIATIVE, NON_CANTRIP, DAMAGE, HOUR_OF_EXERTION }
enum class LongRestPhase { RESTING, INTERRUPTED, COMPLETED }

/**
 * Sheet authority supplies the unmodified maximum, every Hit Die and eligible class features.
 * [bardicInspiration] delegates Font of Inspiration eligibility and recovery to the existing rule;
 * absence grants no Bard feature and preserves historical callers' short-rest behavior.
 */
class LongRestProfile(
    val constitution: AbilityScore,
    val normalMaximumHp: HitPoints,
    allHitDice: List<DieSides>,
    availableHitDice: List<DieSides>,
    shortRestSlotRecovery: Map<SpellCircle, SlotCount> = emptyMap(),
    val bardicInspiration: BardicInspiration? = null,
) {
    val shortRestSlotRecovery = shortRestSlotRecovery.toMap()
    val allHitDice = allHitDice.toList()
    val availableHitDice = availableHitDice.toList()
    init {
        require(constitution.value in 1..30 && normalMaximumHp.value > 0)
        require(this.allHitDice.all { it.value in setOf(6, 8, 10, 12) })
        val remaining = this.allHitDice.toMutableList()
        this.availableHitDice.forEach { require(remaining.remove(it)) }
    }
}

/** The campaign knows which exhaustion sources are recoverable (food/water restrictions still apply). */
class LongRestRecovery(eligibleExhaustion: Set<ConditionInstance>) {
    val eligibleExhaustion = eligibleExhaustion.toSet()
    init {
        require(this.eligibleExhaustion.all { it.condition == Condition.EXHAUSTION })
    }
}

data class LongRestProgress(
    val now: RestMinute,
    val rested: Int = 0,
    val asleep: Int = 0,
    val light: Int = 0,
    val segment: Int = 0,
    val interruptions: Int = 0,
    val phase: LongRestPhase = LongRestPhase.RESTING,
) {
    init {
        require(rested >= 0 && asleep >= 0 && light in 0..120 && segment in 0..rested && interruptions >= 0)
        require(rested.toLong() == asleep.toLong() + light)
    }
    val requiredMinutes: Long get() = 480L + 60L * interruptions
    val canFinish: Boolean get() = phase == LongRestPhase.RESTING && rested >= requiredMinutes && asleep >= 360
}

data class LongRestResult(
    val combatant: Combatant,
    val availableHitDice: List<DieSides>,
    val completedAtMinute: RestMinute,
    val rest: LongRest,
)

data class LongRestSpend(val rest: LongRest, val spend: HitDieSpend)
