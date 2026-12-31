package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.Component
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WorldEntity

typealias Condition = ai.aetherion.domain.Condition

enum class Pool {
    ACTION,
    BONUS_ACTION,
    REACTION,
    SPELL_SLOT,
    FOCUS,
    RAGE,
    CHANNEL_DIVINITY,
    SECOND_WIND,
    ACTION_SURGE,
    LAY_ON_HANDS,
    BARDIC_INSPIRATION,
    ARCANE_RECOVERY,
}
data class Resource(val pool: Pool, val circle: Int = 0) {
    init {
        require(if (pool == Pool.SPELL_SLOT) circle in 1..9 else circle == 0)
    }
}

data class Counter(val left: Int, val maximum: Int) {
    init {
        require(left in 0..maximum)
    }
}

data class DeathTrack(val successes: Int = 0, val failures: Int = 0, val stable: Boolean = false, val dead: Boolean = false) {
    init {
        require(successes in 0..2 && failures in 0..2)
        require(!(stable && dead))
    }
}

data class TemporaryPart(val entity: EntityId, val component: Component, val expiresAtRound: Int)
data class Hazard(val placement: Placement, val onEntry: Effect, val source: ActorId)

/** Stable actor and turn identity shared by a test, its reactions and the effect that consumes the result. */
data class Trigger(val source: ActorId, val target: ActorId, val turn: TurnId)
data class Reaction(val trigger: Trigger, val nonce: Long, val effect: Effect, val depth: Int, val againstProvoker: Boolean = false)

/**
 * Complete in-memory rules snapshot for one encounter, including paused reactions and transient test results.
 * [test] is consumed by health effects; persisted adapters must replay journals rather than retain a spent attack result.
 * [attackTurn] records only unspent attacks of a paid Attack action and is reconstructed by encounter journals.
 * [spellRiders] retains source-specific hit effects through copies, movement and reaction windows; adapters must preserve it.
 * Actor keys and referenced participants are checked here before [CombatEngine] advances the snapshot.
 */
data class CombatState(
    val fighters: Map<ActorId, Combatant>,
    val entities: List<WorldEntity> = emptyList(),
    val temporary: List<TemporaryPart> = emptyList(),
    val hazards: List<Hazard> = emptyList(),
    val areas: List<Placement> = emptyList(),
    val revealed: Set<Pair<ActorId, EntityId>> = emptySet(),
    val window: Reaction? = null,
    val version: Long = 0,
    val test: TestResult? = null,
    val impact: Impact? = null,
    val awaitingConcentration: Trigger? = null,
    val sight: SightLine? = null,
    val metric: DistanceMetric = DistanceMetric.EUCLIDEAN_3D,
    val lines: Map<Pair<ActorId, ActorId>, SightLine> = emptyMap(),
    val slotCasters: Set<ActorId> = emptySet(),
    internal val resistibleSaveVersion: Long? = null,
    val timedMasteries: TimedMasteries = TimedMasteries(),
    val defensiveActions: DefensiveActions = DefensiveActions(),
    val surgeTurn: SurgeTurn = SurgeTurn(),
    val attackTurn: AttackTurn = AttackTurn(),
    val sneakAttackUsed: Set<ActorId> = emptySet(),
    val recklessAttacks: RecklessAttacks = RecklessAttacks(),
    val spellRiders: Set<TimedSpellRider> = emptySet(),
    val attackHelp: Set<AttackHelp> = emptySet(),
) {
    init {
        require(fighters.isNotEmpty() && fighters.all { it.key == it.value.actor.id })
        require(version >= 0)
        require(fighters.keys.containsAll(slotCasters))
        require(fighters.keys.containsAll(timedMasteries.turnsStarted.keys))
        require(timedMasteries.current == null || timedMasteries.current in fighters)
        require(timedMasteries.effects.all { it.source in fighters && it.target in fighters })
        require(spellRiders.all { it.source in fighters && it.target in fighters })
        require(attackHelp.all { it.helper in fighters && it.target in fighters && fighters.keys.containsAll(it.side) })
        require(attackHelp.map { it.helper to it.target }.distinct().size == attackHelp.size)
        require(fighters.keys.containsAll(defensiveActions.dodges.keys + defensiveActions.movement.keys))
        require(surgeTurn.owner == null || surgeTurn.owner in fighters)
        require(attackTurn.owner == null || attackTurn.owner in fighters)
        require(fighters.keys.containsAll(sneakAttackUsed))
        require(fighters.keys.containsAll(recklessAttacks.attacksMade))
        if (metric == DistanceMetric.TACTICAL_GRID_5FT) {
            val origin = fighters.values.first().point
            fighters.values.forEach { metric.feet(origin, it.point) }
        }
    }

    /** Projects domain actors and entities only; this is not a complete encounter save or an observer-safe view. */
    fun campaign() = CampaignState(fighters.values.map { it.actor }, entities)

    /** Replaces one actor and reconciles condition-dependent defensive state against the preceding snapshot. */
    internal fun replace(value: Combatant) = copy(fighters = fighters + (value.actor.id to value)).reconcileDefensiveActions(this)

    /** Rebuilds an existing unique entity with components whose expiry is later than the supplied round. */
    fun effectiveItem(entity: EntityId, round: Int) = temporary.filter { it.entity == entity && it.expiresAtRound > round }
        .fold(requireNotNull(entities.singleOrNull { it.id == entity })) { acc, part -> acc.withComponent(part.component) }
}
