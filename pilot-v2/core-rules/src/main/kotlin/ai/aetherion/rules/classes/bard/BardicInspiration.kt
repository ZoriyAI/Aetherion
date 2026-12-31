package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.RollKind
import ai.aetherion.domain.SpellCircle

/** SRD 5.2.1 pp. 31–32. Time is measured in world seconds, including during combat. */
data class BardicDie(val source: ActorId, val recipient: ActorId, val sides: DieSides, val expiresAt: Long) {
    init {
        require(source != recipient && sides.value in setOf(6, 8, 10, 12) && expiresAt >= 3600)
    }

    fun availableTo(actor: ActorId, now: Long): Boolean = actor == recipient && now in 0 until expiresAt
}

data class BardicGrant(val state: CombatState, val die: BardicDie)
data class BardicRoll(val test: TestResult, val face: Int)

/** A grant and its recipient's later decision are separate operations.
 * The caller persists the die by recipient and replaces any earlier die atomically.
 * Apply the result before resolving consequences of the failed test.
 */
class BardicInspiration(private val level: CharacterLevel, charismaModifier: Int) {
    val maximum = maxOf(1, charismaModifier)
    val sides = sidesAt(level)

    init {
        require(charismaModifier in -5..10)
    }

    private val pool = Resource(Pool.BARDIC_INSPIRATION)
    private val bonus = Resource(Pool.BONUS_ACTION)

    fun uses(actor: Combatant): Counter {
        val stored = actor.resources[pool] ?: return Counter(maximum, maximum)
        require(stored.maximum == maximum)
        return stored
    }

    /**
     * Owns Font of Inspiration's level-five eligibility and recovery after a completed short rest (SRD 5.2.1 p32).
     * [LongRestProfile] supplies this rule to [ShortRest.recoverFeatures]; no caller repeats the level gate.
     * Preserves absent full stocks and every unrelated counter, rejecting a stored maximum inconsistent with [maximum].
     */
    fun afterShortRest(actor: Combatant): Combatant {
        if (level.value < 5) return actor
        val current = uses(actor)
        return if (current.left == current.maximum) actor else actor.adjust(pool, current.maximum, false)
    }

    /**
     * A die retains its size at grant time. Only sizes actually granted at an earned class level are valid;
     * campaign adapters still validate the source Bard, recipient and persisted event history.
     */
    fun supportsGrantedDie(sides: DieSides): Boolean = (1..level.value).any { sidesAt(CharacterLevel(it)) == sides }

    /** Font eligibility belongs here, shared by the campaign's read-only offer and the actual slot payment. */
    fun recoverySlots(actor: Combatant): List<SpellCircle> {
        if (level.value < 5 || actor.death.dead || actor.unableToAct || uses(actor).left == maximum) return emptyList()
        return actor.actor.slots.filter { it.used.value < it.max.value }.map { it.circle }
    }

    /** Font of Inspiration spends a slot without casting a spell or using an action. */
    fun recoverWithSlot(state: CombatState, actor: ActorId, circle: SpellCircle): CombatState {
        require(state.window == null && state.awaitingConcentration == null && !state.awaitingResistance)
        val bard = state.fighters.getValue(actor)
        require(circle in recoverySlots(bard))
        val paid = bard.adjust(Resource(Pool.SPELL_SLOT, circle.value), 1, true)
        return state.replace(paid.adjust(pool, 1, false))
    }

    /** Superior Inspiration, level 18. Initiative restores uses up to a minimum of two. */
    fun atInitiative(actor: Combatant): Combatant {
        if (level.value < 18) return actor
        val current = uses(actor)
        val restore = minOf(2, current.maximum) - current.left
        return if (restore > 0) actor.adjust(pool, restore, false) else actor
    }

    fun grant(
        engine: CombatEngine,
        state: CombatState,
        trigger: Trigger,
        now: Long,
        canSeeOrHear: Boolean,
        activeTurn: ActorId?,
    ): BardicGrant {
        val bard = state.fighters.getValue(trigger.source)
        validateGrant(state, trigger, now, canSeeOrHear, activeTurn, bard)
        val funded = bard.copy(resources = bard.resources + (pool to uses(bard)))
        val paid = state.replace(funded.adjust(pool, 1, true))
        val result = if (activeTurn == null) {
            paid
        } else {
            engine.apply(paid, trigger.copy(target = trigger.source), Effect.SpendResource(bonus))
        }
        return BardicGrant(result, BardicDie(trigger.source, trigger.target, sides, Math.addExact(now, 3600)))
    }

    private fun validateGrant(
        state: CombatState,
        trigger: Trigger,
        now: Long,
        canSeeOrHear: Boolean,
        activeTurn: ActorId?,
        bard: Combatant,
    ) {
        require(now >= 0 && state.window == null && state.awaitingConcentration == null)
        require(trigger.source != trigger.target && canSeeOrHear)
        val recipient = state.fighters.getValue(trigger.target)
        require(!bard.unableToAct && !bard.death.dead && !recipient.death.dead && uses(bard).left > 0)
        require(state.metric.within(bard.point, recipient.point, Feet(60)))
        validateTurn(state, trigger, activeTurn, bard)
    }

    private fun validateTurn(state: CombatState, trigger: Trigger, activeTurn: ActorId?, bard: Combatant) {
        require(state.timedMasteries.current == activeTurn)
        require(activeTurn == null || activeTurn == trigger.source && (bard.resources[bonus]?.left ?: 0) > 0)
    }

    /** A failed roll is required. Natural 1 remains a miss on an attack or a double failure on a death save. */
    fun roll(die: BardicDie, actor: ActorId, now: Long, failed: TestResult, dice: DicePort): BardicRoll {
        validateRoll(die, actor, now, failed)
        val total = requireNotNull(failed.total)
        val dc = requireNotNull(failed.targetNumber)
        val face = dice.checked(die.sides)
        val adjusted = Math.addExact(total, face)
        val success = when {
            failed.natural == 1 && failed.kind in setOf(RollKind.ATTACK, RollKind.DEATH_SAVE) -> false
            else -> adjusted >= dc
        }
        return BardicRoll(failed.copy(total = adjusted, success = success), face)
    }

    private fun validateRoll(die: BardicDie, actor: ActorId, now: Long, failed: TestResult) {
        require(die.availableTo(actor, now) && !failed.success && !failed.automaticFailure)
        require(failed.kind in eligibleRolls)
        val roller = when (failed.kind) {
            RollKind.ATTACK, RollKind.ABILITY_CHECK -> failed.trigger.source
            else -> failed.trigger.target
        }
        require(roller == actor && failed.natural in 1..20)
        val natural = requireNotNull(failed.natural)
        val automaticMiss = natural == 1 && failed.kind in naturalOneFailures
        require(automaticMiss || requireNotNull(failed.total) < requireNotNull(failed.targetNumber))
        require(natural != 20 || failed.kind !in naturalOneFailures)
    }

    private companion object {
        /** Single die-progression authority for new grants and validation of a surviving earlier grant. */
        fun sidesAt(level: CharacterLevel) = DieSides(
            when (level.value) {
                in 1..4 -> 6
                in 5..9 -> 8
                in 10..14 -> 10
                else -> 12
            },
        )

        val eligibleRolls = setOf(
            RollKind.ABILITY_CHECK,
            RollKind.ATTACK,
            RollKind.SAVING_THROW,
            RollKind.DEATH_SAVE,
            RollKind.CONCENTRATION,
            RollKind.MALNUTRITION_SAVE,
        )
        val naturalOneFailures = setOf(RollKind.ATTACK, RollKind.DEATH_SAVE)
    }
}
