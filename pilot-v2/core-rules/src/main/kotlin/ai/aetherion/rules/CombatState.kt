package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorState
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.Component
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.MonsterFacts
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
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

data class Combatant(
    val actor: ActorState,
    val ac: ArmorClass,
    val point: Point3,
    val movementLeft: Double,
    val death: DeathTrack = DeathTrack(),
    val conditions: Set<Condition> = if (actor.hp.value == 0 && !death.dead) fallen else emptySet(),
    val resources: Map<Resource, Counter> = emptyMap(),
    val modifiers: Map<ModifierId, Modifier> = emptyMap(),
    val form: MonsterFacts? = null,
    val creature: CreatureState? = null,
    internal val conditionInstances: Set<ConditionInstance> = emptySet(),
    internal val unconsciousFromHp: Boolean = actor.hp.value == 0 && !death.dead && Condition.UNCONSCIOUS in conditions,
    val dangerSense: Boolean = false,
    val rage: RageState? = null,
) {
    init {
        require(movementLeft.isFinite() && movementLeft >= 0)
        require(actor.hp.value == 0 || death == DeathTrack())
        require(actor.maxHp.value > 0 && actor.hp.value <= actor.maxHp.value)
        require(actor.activeConcentrations.size <= 1)
        require(resources.keys.none { it.pool == Pool.SPELL_SLOT })
    }

    /** Exact recorded sources, including independent unconsciousness alongside zero HP. */
    fun recordedConditionInstances(): Set<ConditionInstance> = conditionInstances.toSet()

    fun isUnconsciousFromHp(): Boolean = unconsciousFromHp

    fun instancesOf(type: Condition): Set<ConditionInstance> {
        if (type !in conditions || (type == Condition.UNCONSCIOUS && unconsciousFromHp)) return emptySet()
        return conditionInstances.filter { it.condition == type }.toSet().ifEmpty { setOf(ConditionInstance(type, null, 0)) }
    }
    val exhaustionLevel get() = instancesOf(Condition.EXHAUSTION).size
    val unableToAct get() = actor.hp.value == 0 || conditions.any { it in incapacitating }
    internal val body get() = form ?: creature?.facts
    val effectiveAc get() = body?.armorClass ?: ac

    internal fun update(
        hp: Int = actor.hp.value,
        maximum: Int = actor.maxHp.value,
        temp: Int = actor.tempHp.value,
        concentration: List<SpellId> = actor.activeConcentrations,
        track: DeathTrack = death,
    ) = copy(
        actor = ActorState(
            actor.id,
            HitPoints(hp),
            HitPoints(maximum),
            HitPoints(temp),
            if (hp == 0) emptyList() else concentration,
            actor.slots,
        ),
        death = track,
    ).withVitalConditions().endIncapacitatedRage()

    // Only the condition caused by reaching zero ends on healing. Independent effects survive.
    private fun withVitalConditions(): Combatant {
        if (death.dead) {
            return copy(
                conditions = conditions - Condition.UNCONSCIOUS,
                conditionInstances = conditionInstances.filterNot { it.condition == Condition.UNCONSCIOUS }.toSet(),
                unconsciousFromHp = false,
            )
        }
        if (actor.hp.value == 0) {
            return copy(conditions = conditions + fallen, unconsciousFromHp = unconsciousFromHp || Condition.UNCONSCIOUS !in conditions)
        }
        if (!unconsciousFromHp) return this
        val independent = conditionInstances.any { it.condition == Condition.UNCONSCIOUS }
        return copy(conditions = if (independent) conditions else conditions - Condition.UNCONSCIOUS, unconsciousFromHp = false)
    }

    internal fun changeCondition(condition: Condition, apply: Boolean, active: Set<ConditionInstance>): Combatant {
        val updated = if (apply) conditions + condition else conditions - condition
        val next = copy(
            conditionInstances = active,
            conditions = if (Condition.UNCONSCIOUS in updated) updated + Condition.PRONE else updated,
            unconsciousFromHp = unconsciousFromHp && condition != Condition.UNCONSCIOUS,
        ).withVitalConditions()
        return if (next.unableToAct) next.update(concentration = emptyList()).copy(rage = null) else next
    }

    private fun endIncapacitatedRage(): Combatant = if (unableToAct || death.dead) copy(rage = null) else this

    companion object {
        private val fallen = setOf(Condition.UNCONSCIOUS, Condition.PRONE)
        private val incapacitating = setOf(
            Condition.INCAPACITATED,
            Condition.PARALYZED,
            Condition.PETRIFIED,
            Condition.STUNNED,
            Condition.UNCONSCIOUS,
        )
    }
}

data class TemporaryPart(val entity: EntityId, val component: Component, val expiresAtRound: Int)
data class Hazard(val placement: Placement, val onEntry: Effect, val source: ActorId)
data class Trigger(val source: ActorId, val target: ActorId, val turn: TurnId)
data class Reaction(val trigger: Trigger, val nonce: Long, val effect: Effect, val depth: Int, val againstProvoker: Boolean = false)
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
    val sneakAttackUsed: Set<ActorId> = emptySet(),
    val recklessAttacks: RecklessAttacks = RecklessAttacks(),
) {
    init {
        require(fighters.isNotEmpty() && fighters.all { it.key == it.value.actor.id })
        require(version >= 0)
        require(fighters.keys.containsAll(slotCasters))
        require(fighters.keys.containsAll(timedMasteries.turnsStarted.keys))
        require(timedMasteries.current == null || timedMasteries.current in fighters)
        require(timedMasteries.effects.all { it.source in fighters && it.target in fighters })
        require(fighters.keys.containsAll(defensiveActions.dodges.keys + defensiveActions.movement.keys))
        require(surgeTurn.owner == null || surgeTurn.owner in fighters)
        require(fighters.keys.containsAll(sneakAttackUsed))
        require(fighters.keys.containsAll(recklessAttacks.attacksMade))
        if (metric == DistanceMetric.TACTICAL_GRID_5FT) {
            val origin = fighters.values.first().point
            fighters.values.forEach { metric.feet(origin, it.point) }
        }
    }
    fun campaign() = CampaignState(fighters.values.map { it.actor }, entities)
    internal fun replace(value: Combatant) = copy(fighters = fighters + (value.actor.id to value)).reconcileDefensiveActions(this)
    fun effectiveItem(entity: EntityId, round: Int) = temporary.filter { it.entity == entity && it.expiresAtRound > round }
        .fold(requireNotNull(entities.singleOrNull { it.id == entity })) { acc, part -> acc.withComponent(part.component) }
}
