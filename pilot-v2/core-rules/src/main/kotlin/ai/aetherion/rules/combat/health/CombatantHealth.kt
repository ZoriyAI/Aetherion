package ai.aetherion.rules

import ai.aetherion.domain.RollKind

/**
 * Sole combat vitality adjudicator. [DamageRules] supplies damage after reductions and resistances;
 * [HealthEffects], rests and death checks supply typed causes instead of replacement health values.
 * No dice, resource payment or persistence occurs here. [Combatant.changeHealth] applies each result
 * atomically, including independent condition provenance, broken concentration and incapacitated Rage.
 */
internal class CombatantHealth(private val unit: Combatant) {
    private val before = HealthResolution(unit.actor.hp.value, unit.actor.maxHp.value, unit.actor.tempHp.value, unit.death)

    /** Resolves an already-admitted cause against this immutable snapshot, without changing the source actor. */
    fun resolve(change: HealthChange): HealthResolution = when (change) {
        is HealthChange.Damage -> damage(change)
        is HealthChange.Heal -> heal(change.amount)
        is HealthChange.Temporary -> temporary(change)
        is HealthChange.Maximum -> maximum(change.delta)
        is HealthChange.Rest -> rest(change)
        is HealthChange.DeathSave -> deathSave(change.result)
        is HealthChange.Stabilize -> stabilize(change.result)
        HealthChange.Death -> before.copy(hp = 0, death = DeathTrack(dead = true))
    }

    /** Temporary HP absorbs final damage before current HP; massive damage and zero-HP failures share this remainder. */
    private fun damage(change: HealthChange.Damage): HealthResolution {
        require(change.taken >= 0)
        val absorbed = minOf(change.taken, before.temporary)
        val remaining = change.taken - absorbed
        val track = when {
            remaining - before.hp >= before.maximum -> DeathTrack(dead = true)
            before.hp > 0 || change.taken == 0 || before.death.dead -> before.death
            else -> before.death.failed(if (change.critical) 2 else 1)
        }
        return before.copy(hp = (before.hp - remaining).coerceAtLeast(0), temporary = before.temporary - absorbed, death = track)
    }

    /** Ordinary healing cannot revive the dead; positive recovery resets the entire death-save track. */
    private fun heal(amount: Int): HealthResolution {
        require(!before.death.dead)
        val hp = healedHp(unit.actor.hp, unit.actor.maxHp, amount).value
        return before.copy(hp = hp, death = if (hp > 0) DeathTrack() else before.death)
    }

    /** A new temporary pool replaces the old one only when the caller records that choice; pools never add. */
    private fun temporary(change: HealthChange.Temporary): HealthResolution {
        require(change.amount >= 0 && !before.death.dead)
        return if (change.replace || before.temporary == 0) before.copy(temporary = change.amount) else before
    }

    /** Maximum changes preserve current HP up to the new cap; a nonpositive maximum is rejected. */
    private fun maximum(delta: Int): HealthResolution {
        val maximum = Math.addExact(before.maximum, delta)
        require(maximum > 0)
        return before.copy(hp = minOf(maximum, before.hp), maximum = maximum)
    }

    /** A completed long rest restores the normal maximum without removing an increase and expires temporary HP. */
    private fun rest(change: HealthChange.Rest): HealthResolution {
        require(!before.death.dead && change.normalMaximum.value > 0)
        val maximum = maxOf(before.maximum, change.normalMaximum.value)
        return HealthResolution(maximum, maximum, 0, DeathTrack())
    }

    /** Consumes an adjudicated death-save result; only a successful natural twenty restores one HP. */
    private fun deathSave(result: TestResult): HealthResolution {
        requireDeathSave(result)
        return when {
            result.success && result.natural == 20 -> before.copy(hp = 1, death = DeathTrack())
            result.natural == 1 -> before.copy(death = before.death.failed(2))
            !result.success -> before.copy(death = before.death.failed(1))
            before.death.successes == 2 -> before.copy(death = DeathTrack(stable = true))
            else -> before.copy(death = before.death.copy(successes = before.death.successes + 1))
        }
    }

    /** Rejects an ineligible actor or another test's result before the death-save outcome is applied. */
    private fun requireDeathSave(result: TestResult) {
        require(!before.death.dead && !before.death.stable && before.hp == 0)
        require(result.kind == RollKind.DEATH_SAVE && result.trigger.source == unit.actor.id && result.trigger.target == unit.actor.id)
    }

    /** SRD 5.2.1 p18: successful Help resets both counts without healing or removing unconsciousness. */
    private fun stabilize(result: TestResult): HealthResolution {
        require(before.hp == 0 && !before.death.dead && !before.death.stable)
        require(result.kind == RollKind.ABILITY_CHECK && result.success && result.targetNumber == 10)
        require(result.trigger.target == unit.actor.id && result.trigger.source != unit.actor.id)
        return before.copy(death = DeathTrack(stable = true))
    }
}

/** One or two failed saves clear stabilization; the third failure becomes a single terminal track. */
internal fun DeathTrack.failed(count: Int) =
    if (failures + count >= 3) DeathTrack(dead = true) else copy(failures = failures + count, stable = false)
