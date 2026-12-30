package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellSlots
import ai.aetherion.rules.Condition
import ai.aetherion.rules.ConditionInstance
import ai.aetherion.rules.Counter
import ai.aetherion.rules.DeathTrack
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource

@JvmRecord
internal data class RuntimeDeath(val successes: Int, val failures: Int, val stable: Boolean, val dead: Boolean) {
    init {
        track()
    }
    fun track() = DeathTrack(successes, failures, stable, dead)
}

@JvmRecord
internal data class RuntimeCondition(val condition: Condition, val source: String?, val version: Long, val grappleRange: Int?) {
    init {
        instance()
    }
    fun instance() = ConditionInstance(condition, source?.let(::ActorId), version, grappleRange?.let(::Feet))
}

@JvmRecord
internal data class RuntimeSlot(val circle: Int, val used: Int, val maximum: Int, val shortRestRecovery: Int) {
    init {
        require(used in 0..maximum && shortRestRecovery in 0..maximum)
        slot()
    }
    fun slot() = SpellSlots(SpellCircle(circle), SlotCount(used), SlotCount(maximum))
}

@JvmRecord
internal data class RuntimePool(val pool: Pool, val left: Int, val maximum: Int) {
    init {
        require(pool != Pool.SPELL_SLOT)
        counter()
    }
    fun resource() = Resource(pool)
    fun counter() = Counter(left, maximum)
}

@JvmRecord
internal data class RuntimePoint(val x: Double, val y: Double, val z: Double) {
    init {
        point()
    }
    fun point() = Point3(x, y, z)
}
