package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.FireCone
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellAreaSpec
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponStrike

/** Trusted ruling for each potentially affected point, in adjudicated order. Includes allies. */
data class FireDefense(val actor: ActorId, val cover: Cover, val dexSave: Int)

data class BreathRun internal constructor(
    val state: CombatState,
    val source: ActorId,
    val turn: TurnId,
    val profile: FireCone,
    val sharedDamage: Int,
    val remaining: List<FireDefense>,
    val awaitingDecision: Boolean = false,
) {
    val completed get() = remaining.isEmpty() && state.awaitingConcentration == null
    internal fun trigger() = Trigger(source, remaining.first().actor, turn)
}

/** Only applies reviewed fire cones. Saving throws, paid decisions and concentration remain interruptible. */
class FireBreath internal constructor(private val engine: CombatEngine, private val dice: DicePort) {
    fun begin(
        state: CombatState,
        order: TurnOrder,
        turn: TurnId,
        direction: Point3,
        defenses: List<FireDefense>,
        includeOrigin: Boolean = false,
    ): BreathRun {
        val source = order.current
        val unit = state.fighters.getValue(source)
        val creature = requireNotNull(unit.creature)
        require(unit.form == null && !unit.unableToAct && !creature.breathSpent && creature.lastStart == order.round)
        val profile = requireNotNull(creature.facts.traits.fireCone)
        val cone = Placement(SpellAreaSpec.Cone(profile.length), listOf(unit.point), direction, includeOrigin)
        val points = state.fighters.filterValues { cone.contains(it.point) { _, _ -> true } }.keys
        require(defenses.size == points.size && defenses.map { it.actor }.toSet() == points)
        val targets = defenses.filter { it.cover != Cover.TOTAL }
        val action = Effect.SpendResource(Resource(Pool.ACTION))
        val paid = engine.apply(state, Trigger(source, source, turn), action)
        val spent = paid.fighters.getValue(source).copy(creature = creature.copy(breathSpent = true))
        val damage = if (targets.isEmpty()) 0 else (1..profile.dice.value).sumOf { dice.checked(DieSides(6)) }
        return BreathRun(paid.replace(spent).copy(test = null, impact = null), source, turn, profile, damage, targets)
    }

    fun save(run: BreathRun): BreathRun {
        require(!run.completed && !run.awaitingDecision && run.state.awaitingConcentration == null)
        val target = run.remaining.first()
        val bonus = Math.addExact(target.dexSave, SightLine(target.cover, false).defenseBonus)
        val op = Effect.SavingThrow(bonus, run.profile.dc, SaveAbility.DEX)
        return run.copy(state = engine.apply(run.state, run.trigger(), op), awaitingDecision = true)
    }

    fun resolve(run: BreathRun, spendResistance: Boolean): BreathRun {
        require(run.awaitingDecision)
        val trigger = run.trigger()
        val state = if (spendResistance) {
            run.state.useLegendaryResistance(trigger.target, run.state.version)
        } else {
            run.state
        }
        val strike = WeaponStrike(DamageType.FIRE, null, run.sharedDamage)
        val op = Effect.DealDamage(strike, result = DamageBasis.SAVE_FOR_HALF)
        val next = engine.apply(state, trigger, op)
        return run.copy(state = next, remaining = run.remaining.drop(1), awaitingDecision = false)
    }

    fun concentration(run: BreathRun, actor: ActorId, version: Long, bonus: Int): BreathRun =
        run.copy(state = engine.concentrationSave(run.state, actor, version, bonus))

    fun resistance(run: BreathRun, actor: ActorId, version: Long, spend: Boolean): BreathRun =
        run.copy(state = run.state.resolveConcentrationResistance(actor, version, spend))
}
