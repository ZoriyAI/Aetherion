package ai.aetherion.server

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellSlots
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Counter
import ai.aetherion.rules.LongRest
import ai.aetherion.rules.LongRestProfile
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.RestMinute

@JvmRecord
internal data class LongRestSlot(val circle: Int, val used: Int, val maximum: Int, val shortRestRecovery: Int) {
    fun slot() = SpellSlots(SpellCircle(circle), SlotCount(used), SlotCount(maximum)).also { require(used <= maximum) }
}

@JvmRecord
internal data class LongRestPool(val pool: Pool, val left: Int, val maximum: Int)

/** Server-authored diagnostic seed, not a player command or a complete character save. */
@JvmRecord
internal data class LongRestSetup(
    val owner: String,
    val hp: Int,
    val maximum: Int,
    val normalMaximum: Int,
    val constitution: Int,
    val allDice: List<Int>,
    val available: List<Int>,
    val temporary: Int,
    val slots: List<LongRestSlot>,
    val resources: List<LongRestPool>,
    val conditions: Set<Condition>,
    val startedAt: Long,
    val lastCompletedAt: Long?,
) {
    fun start(): LongRest {
        require(slots.map { it.circle }.distinct().size == slots.size)
        require(resources.map { it.pool }.distinct().size == resources.size)
        val pools = resources.associate { Resource(it.pool) to Counter(it.left, it.maximum) }
        val actor = ActorStateCodec.restore(
            ActorId(owner),
            HitPoints(hp),
            HitPoints(maximum),
            HitPoints(temporary),
            slots = slots.map {
                it.slot()
            },
        )
        val unit = CombatantFactory.assemble(actor, ArmorClass(0), Point3(0.0, 0.0, 0.0), 0.0, conditions = conditions, resources = pools)
        val shortSlots = slots.filter { it.shortRestRecovery > 0 }.associate { SpellCircle(it.circle) to SlotCount(it.shortRestRecovery) }
        require(slots.all { it.shortRestRecovery in 0..it.maximum })
        val profile = LongRestProfile(
            AbilityScore(constitution),
            HitPoints(normalMaximum),
            allDice.map(::DieSides),
            available.map(::DieSides),
            shortSlots,
        )
        return LongRest.start(unit, profile, RestMinute(startedAt), lastCompletedAt?.let(::RestMinute))
    }
}

internal enum class LongRestChoice { SLEEP, LIGHT, INITIATIVE, NON_CANTRIP, DAMAGE, EXERTION, SPEND, RESUME, FINISH }

@JvmRecord
internal data class LongRestOrder(val choice: LongRestChoice, val value: Long, val recoverExhaustion: Boolean) {
    init {
        require(!recoverExhaustion || choice == LongRestChoice.FINISH)
    }
}

@JvmRecord
internal data class LongRestDecision(val actor: String, val order: LongRestOrder, val rolls: List<ThrownFace>)

@JvmRecord
internal data class LongRestJournal(val setup: LongRestSetup, val decisions: List<LongRestDecision>)
