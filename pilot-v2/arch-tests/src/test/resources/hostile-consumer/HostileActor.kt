package hostile

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorState
import ai.aetherion.domain.HitPoints

fun fabricateActor(): ActorState = ActorState(ActorId("forged"), HitPoints(10), HitPoints(10))
