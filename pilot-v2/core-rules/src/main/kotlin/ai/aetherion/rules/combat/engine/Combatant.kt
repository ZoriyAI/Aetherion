package ai.aetherion.rules

import ai.aetherion.domain.ActorState
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.MonsterFacts
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId

/**
 * Immutable combat projection of a domain actor, rebuilt from trusted sheet and runtime facts.
 * Transient capabilities such as [champion] are inputs to rule policies, not saved class choices or wire permissions.
 * [actor] owns vitality and slots; condition provenance distinguishes zero-HP unconsciousness from independent effects.
 * Construction and explicit copy are internal to the rules module; external adapters use
 * [CombatantFactory] and named projection transitions. Architecture gates restrict those entry points.
 * Every construction snapshots the four collection fields into read-only builders, including
 * copies produced by internal resource, modifier, turn and condition transitions.
 */
class Combatant internal constructor(
    val actor: ActorState,
    val ac: ArmorClass,
    val point: Point3,
    val movementLeft: Double,
    val death: DeathTrack = DeathTrack(),
    conditions: Set<Condition> = initialConditions(actor, death),
    resources: Map<Resource, Counter> = emptyMap(),
    modifiers: Map<ModifierId, Modifier> = emptyMap(),
    val form: MonsterFacts? = null,
    val creature: CreatureState? = null,
    conditionInstances: Set<ConditionInstance> = emptySet(),
    internal val unconsciousFromHp: Boolean = initialUnconsciousFromHp(actor, death, conditions),
    val dangerSense: Boolean = false,
    val rage: RageState? = null,
    val champion: Boolean = false,
    val firstHitRider: FirstHitRider? = null,
) {
    val conditions: Set<Condition> = buildSet { addAll(conditions) }
    val resources: Map<Resource, Counter> = buildMap { putAll(resources) }
    val modifiers: Map<ModifierId, Modifier> = buildMap { putAll(modifiers) }
    internal val conditionInstances: Set<ConditionInstance> = buildSet { addAll(conditionInstances) }

    init {
        require(movementLeft.isFinite() && movementLeft >= 0)
        require(actor.hp.value == 0 || death == DeathTrack())
        require(this.resources.keys.none { it.pool == Pool.SPELL_SLOT })
    }

    /** Exact recorded sources, including independent unconsciousness alongside zero HP. */
    fun recordedConditionInstances(): Set<ConditionInstance> = conditionInstances

    /** Identifies unconsciousness caused by zero HP, which healing may remove without ending independent conditions. */
    fun isUnconsciousFromHp(): Boolean = unconsciousFromHp

    /** Returns independent sources even at zero HP; the vitality marker never becomes a removable instance. */
    fun instancesOf(type: Condition): Set<ConditionInstance> {
        if (type !in conditions) return emptySet()
        return conditionInstances.filter { it.condition == type }.toSet().ifEmpty {
            if (type == Condition.UNCONSCIOUS && unconsciousFromHp) emptySet() else setOf(ConditionInstance(type, null, 0))
        }
    }
    val exhaustionLevel get() = instancesOf(Condition.EXHAUSTION).size
    val unableToAct get() = actor.hp.value == 0 || conditions.any { it in incapacitating }
    internal val body get() = form ?: creature?.facts
    val effectiveAc get() = body?.armorClass ?: ac

    /** Delegates every admitted HP change to [CombatantHealth] and reconciles all derived vitality state atomically. */
    internal fun changeHealth(change: HealthChange): Combatant = applyHealth(CombatantHealth(this).resolve(change))

    /** Concentration changes preserve all HP and death facts; zero HP always prevents concentration. */
    internal fun changeConcentration(spells: List<SpellId>): Combatant = copy(
        actor = actor.withConcentration(if (actor.hp.value == 0) emptyList() else spells),
    ).withVitalConditions().endIncapacitatedRage()

    /** Only resolved health facts enter the actor; callers cannot supply a raw replacement through this method. */
    private fun applyHealth(result: HealthResolution): Combatant = copy(
        actor = actor.withResolvedHealth(HitPoints(result.hp), HitPoints(result.maximum), HitPoints(result.temporary))
            .withConcentration(if (result.hp == 0) emptyList() else actor.activeConcentrations),
        death = result.death,
    ).withVitalConditions().endIncapacitatedRage()

    /** Applies an already-resolved condition-source set, preserving vitality-derived unconsciousness separately. */
    internal fun changeCondition(condition: Condition, apply: Boolean, active: Set<ConditionInstance>): Combatant {
        val updated = if (apply) conditions + condition else conditions - condition
        val next = copy(
            conditionInstances = active,
            conditions = if (Condition.UNCONSCIOUS in updated) updated + Condition.PRONE else updated,
        ).withVitalConditions()
        return if (next.unableToAct) next.changeConcentration(emptyList()).copy(rage = null) else next
    }

    /** Rebuilds every field through the shared collection snapshots; omitted arguments preserve this exact projection. */
    internal fun copy(
        actor: ActorState = this.actor,
        ac: ArmorClass = this.ac,
        point: Point3 = this.point,
        movementLeft: Double = this.movementLeft,
        death: DeathTrack = this.death,
        conditions: Set<Condition> = this.conditions,
        resources: Map<Resource, Counter> = this.resources,
        modifiers: Map<ModifierId, Modifier> = this.modifiers,
        form: MonsterFacts? = this.form,
        creature: CreatureState? = this.creature,
        conditionInstances: Set<ConditionInstance> = this.conditionInstances,
        unconsciousFromHp: Boolean = this.unconsciousFromHp,
        dangerSense: Boolean = this.dangerSense,
        rage: RageState? = this.rage,
        champion: Boolean = this.champion,
        firstHitRider: FirstHitRider? = this.firstHitRider,
    ): Combatant = Combatant(
        actor,
        ac,
        point,
        movementLeft,
        death,
        conditions,
        resources,
        modifiers,
        form,
        creature,
        conditionInstances,
        unconsciousFromHp,
        dangerSense,
        rage,
        champion,
        firstHitRider,
    )

    override fun equals(other: Any?): Boolean = this === other || (other is Combatant && combatantFields.all { it(this) == it(other) })

    override fun hashCode(): Int = combatantFields.fold(0) { hash, field -> 31 * hash + (field(this)?.hashCode() ?: 0) }

    override fun toString(): String = combatantFields.joinToString(prefix = "Combatant(", postfix = ")") { "${it.name}=${it(this)}" }

    companion object {
        /** Shared construction defaults; dead actors do not acquire zero-HP unconsciousness. */
        internal fun initialConditions(actor: ActorState, death: DeathTrack): Set<Condition> =
            if (actor.hp.value == 0 && !death.dead) fallen else emptySet()

        /** Explicit restored conditions retain their provenance; only the shared zero-HP default supplies this marker. */
        internal fun initialUnconsciousFromHp(actor: ActorState, death: DeathTrack, conditions: Set<Condition>): Boolean =
            Condition.UNCONSCIOUS in initialConditions(actor, death) && Condition.UNCONSCIOUS in conditions

        internal val fallen: Set<Condition> = buildSet {
            add(Condition.UNCONSCIOUS)
            add(Condition.PRONE)
        }
        private val incapacitating = setOf(
            Condition.INCAPACITATED,
            Condition.PARALYZED,
            Condition.PETRIFIED,
            Condition.STUNNED,
            Condition.UNCONSCIOUS,
        )
    }
}

/** One declaration-order list drives value equality, hashing and diagnostics. */
private val combatantFields = listOf(
    Combatant::actor,
    Combatant::ac,
    Combatant::point,
    Combatant::movementLeft,
    Combatant::death,
    Combatant::conditions,
    Combatant::resources,
    Combatant::modifiers,
    Combatant::form,
    Combatant::creature,
    Combatant::conditionInstances,
    Combatant::unconsciousFromHp,
    Combatant::dangerSense,
    Combatant::rage,
    Combatant::champion,
    Combatant::firstHitRider,
)
