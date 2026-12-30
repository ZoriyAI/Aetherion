package ai.aetherion.server

import ai.aetherion.domain.ActorState
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.MonsterFacts
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.Counter
import ai.aetherion.rules.CreatureState
import ai.aetherion.rules.DeathTrack
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.RageState
import ai.aetherion.rules.Resource

/** Rebuilds retained test scenarios through the public factory, preserving all unspecified projection facts. */
internal fun Combatant.tweaked(
    actor: ActorState = this.actor,
    ac: ArmorClass = this.ac,
    point: Point3 = this.point,
    movementLeft: Double = this.movementLeft,
    death: DeathTrack = this.death,
    conditions: Set<ai.aetherion.domain.Condition> = this.conditions,
    resources: Map<Resource, Counter> = this.resources,
    modifiers: Map<ModifierId, Modifier> = this.modifiers,
    form: MonsterFacts? = this.form,
    creature: CreatureState? = this.creature,
    dangerSense: Boolean = this.dangerSense,
    rage: RageState? = this.rage,
    champion: Boolean = this.champion,
): Combatant = CombatantFactory.assemble(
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
    conditionInstances = recordedConditionInstances(),
    unconsciousFromHp = isUnconsciousFromHp(),
    dangerSense = dangerSense,
    rage = rage,
    champion = champion,
)
