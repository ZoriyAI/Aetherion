package hostile

import ai.aetherion.domain.ActorState
import ai.aetherion.rules.Combatant

fun replaceActor(unit: Combatant, forged: ActorState): Combatant = unit.copy(actor = forged)
