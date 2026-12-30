package ai.aetherion.rules

import ai.aetherion.domain.ActorState
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.MonsterFacts
import ai.aetherion.domain.Point3

/**
 * Reconstructs a combat projection from trusted sheet or saved runtime facts. [Combatant] owns
 * its invariants; this adapter performs no health, slot, condition or action-economy calculation.
 * Architecture gates restrict production callers to approved reconstruction and projection adapters.
 * Null condition/provenance arguments derive the same zero-HP defaults as internal construction;
 * explicit values preserve independent condition sources from the recorded encounter.
 */
object CombatantFactory {
    /** Builds a validated projection with read-only snapshots of supplied collections, preserving condition provenance. */
    fun assemble(
        actor: ActorState,
        ac: ArmorClass,
        point: Point3,
        movementLeft: Double,
        death: DeathTrack = DeathTrack(),
        conditions: Set<Condition>? = null,
        resources: Map<Resource, Counter> = emptyMap(),
        modifiers: Map<ModifierId, Modifier> = emptyMap(),
        form: MonsterFacts? = null,
        creature: CreatureState? = null,
        conditionInstances: Set<ConditionInstance> = emptySet(),
        unconsciousFromHp: Boolean? = null,
        dangerSense: Boolean = false,
        rage: RageState? = null,
        champion: Boolean = false,
        firstHitRider: FirstHitRider? = null,
    ): Combatant {
        val applied = conditions ?: Combatant.initialConditions(actor, death)
        val fromHp = unconsciousFromHp ?: Combatant.initialUnconsciousFromHp(actor, death, applied)
        return Combatant(
            actor = actor,
            ac = ac,
            point = point,
            movementLeft = movementLeft,
            death = death,
            conditions = applied,
            resources = resources,
            modifiers = modifiers,
            form = form,
            creature = creature,
            conditionInstances = conditionInstances,
            unconsciousFromHp = fromHp,
            dangerSense = dangerSense,
            rage = rage,
            champion = champion,
            firstHitRider = firstHitRider,
        )
    }
}
