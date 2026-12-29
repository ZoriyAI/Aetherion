package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.modifier

/** Events the caller records while attesting that the short-rest interval remained uninterrupted. */
enum class RestInterruption { INITIATIVE, NON_CANTRIP, DAMAGE }

/** One committed Hit Die face and actual restored HP, which may be smaller than its healing roll at the HP cap. */
data class HitDieSpend(val sides: DieSides, val face: Int, val recovered: HitPoints)

/** Receipt and immutable continuation after exactly one authorized Hit Die expenditure. */
data class RestStep(val remaining: ShortRest, val spend: HitDieSpend)

/**
 * Completed short-rest snapshot for one owner, with player-authorized Hit Die spending. SRD 5.2.1 p187.
 * [complete] attests to downtime without rolling; each [spend] samples one die and returns the next snapshot.
 */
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

    /** Rejects a different actor or stale vitality snapshot before [LongRestBenefits] restores class resources. */
    internal fun requireOwner(unit: Combatant) {
        require(unit.actor.id == owner && unit.actor.hp == hp && unit.actor.maxHp == maximum && !unit.death.dead)
    }

    /**
     * Validates ownership and an available die before sampling one checked face through [rolls].
     * The domain Constitution modifier, minimum healing and HP cap apply before the actual recovery is recorded.
     */
    fun spend(actor: ActorId, die: DieSides, rolls: DicePort): RestStep {
        require(actor == owner && die in available)
        val face = rolls.checked(die)
        val after = healedHp(hp, maximum, maxOf(1, face + modifier))
        val next = ShortRest(owner, after, maximum, modifier, available - die)
        return RestStep(next, HitDieSpend(die, face, HitPoints(after.value - hp.value)))
    }

    companion object {
        /** Records an uninterrupted hour for a positive-HP snapshot; elapsed time is supplied by the trusted caller. */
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
            return ShortRest(owner, hp, maximum, constitution.modifier(), dice)
        }
    }
}
