package hostile

import ai.aetherion.domain.ActorState
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Combatant

fun fabricateCombatant(actor: ActorState): Combatant = Combatant(actor, ArmorClass(10), Point3(0.0, 0.0, 0.0), 0.0)
