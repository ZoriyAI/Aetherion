package hostile

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.CombatantFactory

fun restored(): Combatant = CombatantFactory.assemble(
    ActorStateCodec.restore(ActorId("saved"), HitPoints(10), HitPoints(10)),
    ArmorClass(10),
    Point3(0.0, 0.0, 0.0),
    0.0,
)
