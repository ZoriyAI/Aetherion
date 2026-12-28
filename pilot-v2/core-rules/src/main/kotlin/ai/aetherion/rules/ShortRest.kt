package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.HitPoints

enum class RestInterruption { INITIATIVE, NON_CANTRIP, DAMAGE }

data class HitDieSpend(val sides: DieSides, val face: Int, val recovered: HitPoints)

data class RestStep(val remaining: ShortRest, val spend: HitDieSpend)

/** The caller attests to elapsed downtime and authorizes each single spend. SRD 5.2.1 p. 187. */
class ShortRest private constructor(
    val owner: ActorId,
    val hp: HitPoints,
    private val maximum: HitPoints,
    private val modifier: Int,
    dice: List<DieSides>,
) {
    val available: List<DieSides> = buildList { addAll(dice) }

    /** Apply the existing feature policy only to this completed rest's owner and HP snapshot. */
    fun recoverFeatures(unit: Combatant, profile: LongRestProfile): Combatant {
        requireOwner(unit)
        return LongRestBenefits.shortRest(unit, profile)
    }

    internal fun requireOwner(unit: Combatant) {
        require(unit.actor.id == owner && unit.actor.hp == hp && unit.actor.maxHp == maximum && !unit.death.dead)
    }

    fun spend(actor: ActorId, die: DieSides, rolls: DicePort): RestStep {
        require(actor == owner && die in available)
        val face = rolls.checked(die)
        val after = healedHp(hp, maximum, maxOf(1, face + modifier))
        val next = ShortRest(owner, after, maximum, modifier, available - die)
        return RestStep(next, HitDieSpend(die, face, HitPoints(after.value - hp.value)))
    }

    companion object {
        fun complete(
            owner: ActorId,
            hp: HitPoints,
            maximum: HitPoints,
            constitution: AbilityScore,
            dice: List<DieSides>,
            minutes: Int,
            interruptions: Set<RestInterruption>,
        ): ShortRest {
            require(minutes >= 60 && interruptions.isEmpty())
            require(hp.value in 1..maximum.value && constitution.value in 1..30)
            require(dice.all { it.value in setOf(6, 8, 10, 12) })
            return ShortRest(owner, hp, maximum, Math.floorDiv(constitution.value - 10, 2), dice)
        }
    }
}
