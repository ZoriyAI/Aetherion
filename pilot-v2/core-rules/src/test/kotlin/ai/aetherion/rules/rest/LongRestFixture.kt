package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.SpellSlots

internal open class LongRestFixture {
    protected val owner = ActorId("hero")
    protected val d8 = DieSides(8)
    protected val d10 = DieSides(10)
    protected val profile = LongRestProfile(AbilityScore(14), HitPoints(20), listOf(d8, d8, d10), listOf(d8, d10))
    protected val noExhaustion = LongRestRecovery(emptySet())
    protected fun unit(hp: Int = 3) = Combatant(
        ActorStateCodec.restore(
            owner,
            HitPoints(hp),
            HitPoints(12),
            HitPoints(7),
            listOf(SpellId("focus")),
            listOf(SpellSlots(SpellCircle(1), SlotCount(2), SlotCount(3))),
        ),
        ArmorClass(12),
        Point3(0.0, 0.0, 0.0),
        0.0,
        resources = mapOf(
            Resource(Pool.RAGE) to Counter(0, 3),
            Resource(Pool.FOCUS) to Counter(1, 4),
            Resource(Pool.CHANNEL_DIVINITY) to Counter(0, 2),
            Resource(Pool.REACTION) to Counter(0, 1),
        ),
    )
    protected fun start(unit: Combatant = unit()) = LongRest.start(unit, profile, RestMinute(0))
    protected fun LongRest.sleep(minutes: Int) = advance(owner, LongRestActivity.SLEEP, RestMinutes(minutes))
    protected fun LongRest.light(minutes: Int) = advance(owner, LongRestActivity.LIGHT_ACTIVITY, RestMinutes(minutes))
    protected fun LongRest.done() = finish(owner, progress.now, noExhaustion)
}
