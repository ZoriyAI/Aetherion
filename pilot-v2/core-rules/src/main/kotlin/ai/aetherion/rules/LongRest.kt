package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.DieSides

/** Trusted downtime facts, not player-authored time or a model-authored healing result. SRD 5.2.1 p185. */
class LongRest private constructor(
    val combatant: Combatant,
    val profile: LongRestProfile,
    val progress: LongRestProgress,
    val availableHitDice: List<DieSides>,
    val shortRest: ShortRest? = null,
    private val sleepCondition: ConditionInstance? = null,
) {
    val owner: ActorId get() = combatant.actor.id

    fun advance(actor: ActorId, activity: LongRestActivity, minutes: RestMinutes): LongRest {
        require(actor == owner && progress.phase == LongRestPhase.RESTING && !combatant.death.dead)
        val sleeping = activity == LongRestActivity.SLEEP
        val awake = LongRestBenefits.wake(combatant, sleepCondition)
        val (unit, condition) = if (sleeping) LongRestBenefits.sleep(awake) else awake to null
        val next = progress.copy(
            now = progress.now.after(minutes),
            rested = Math.addExact(progress.rested, minutes.value),
            asleep = Math.addExact(progress.asleep, if (sleeping) minutes.value else 0),
            light = Math.addExact(progress.light, if (sleeping) 0 else minutes.value),
            segment = Math.addExact(progress.segment, minutes.value),
        )
        return LongRest(unit, profile, next, availableHitDice, sleepCondition = condition)
    }

    /** endsAt is an adjudicated interruption boundary; late resume must start a new full rest. */
    fun interrupt(actor: ActorId, cause: LongRestInterruption, endsAt: RestMinute = progress.now): LongRest {
        require(actor == owner && progress.phase == LongRestPhase.RESTING && endsAt.value >= progress.now.value)
        require(cause != LongRestInterruption.HOUR_OF_EXERTION || endsAt.value - progress.now.value >= 60)
        val awake = LongRestBenefits.wake(combatant, sleepCondition)
        val benefit = if (progress.segment >= 60 && awake.actor.hp.value > 0) {
            ShortRest.complete(
                owner,
                awake.actor.hp,
                awake.actor.maxHp,
                profile.constitution,
                availableHitDice,
                progress.segment,
                emptySet(),
            )
        } else {
            null
        }
        val next = progress.copy(
            now = endsAt,
            interruptions = Math.incrementExact(progress.interruptions),
            phase = LongRestPhase.INTERRUPTED,
        )
        val unit = if (benefit == null) awake else LongRestBenefits.shortRest(awake, profile)
        return LongRest(unit, profile, next, availableHitDice, benefit)
    }

    /** Commits the one Hit Die receipt as ordinary healing through [CombatantHealth], retaining the remaining dice. */
    fun spend(actor: ActorId, die: DieSides, dice: DicePort): LongRestSpend {
        require(actor == owner && progress.phase == LongRestPhase.INTERRUPTED)
        val step = requireNotNull(shortRest).spend(actor, die, dice)
        val unit = combatant.changeHealth(HealthChange.Heal(step.spend.recovered.value))
        val next = LongRest(unit, profile, progress, step.remaining.available, step.remaining)
        return LongRestSpend(next, step.spend)
    }

    /** Call after applying the interruption to the returned awake combatant, with no intervening downtime. */
    fun resume(actor: ActorId, atMinute: RestMinute, afterInterruption: Combatant = combatant): LongRest {
        require(actor == owner && progress.phase == LongRestPhase.INTERRUPTED && atMinute == progress.now)
        require(afterInterruption.actor.id == owner && !afterInterruption.death.dead)
        return LongRest(afterInterruption, profile, progress.copy(phase = LongRestPhase.RESTING, segment = 0), availableHitDice)
    }

    fun finish(actor: ActorId, atMinute: RestMinute, recovery: LongRestRecovery): LongRestResult {
        require(actor == owner && progress.canFinish && atMinute == progress.now && !combatant.death.dead)
        val awake = LongRestBenefits.wake(combatant, sleepCondition)
        require(awake.instancesOf(Condition.EXHAUSTION).containsAll(recovery.eligibleExhaustion))
        val unit = LongRestBenefits.apply(awake, profile, recovery)
        val finished = LongRest(unit, profile, progress.copy(phase = LongRestPhase.COMPLETED), profile.allHitDice)
        return LongRestResult(unit, profile.allHitDice, atMinute, finished)
    }

    /** End an unfinished rest without granting long-rest benefits. */
    fun abandon(actor: ActorId): Combatant {
        require(actor == owner && progress.phase != LongRestPhase.COMPLETED)
        return LongRestBenefits.wake(combatant, sleepCondition)
    }

    companion object {
        fun start(unit: Combatant, profile: LongRestProfile, atMinute: RestMinute, lastCompletedAtMinute: RestMinute? = null): LongRest {
            require(unit.actor.hp.value >= 1 && !unit.death.dead)
            require(lastCompletedAtMinute == null || atMinute.value - lastCompletedAtMinute.value >= 960)
            return LongRest(unit, profile, LongRestProgress(atMinute), profile.availableHitDice)
        }
    }
}
