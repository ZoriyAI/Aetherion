package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3

internal object RangedAttackFixture {
    val attacker = TimedMasteryFixture.first
    val nearby = TimedMasteryFixture.second
    val target = TimedMasteryFixture.target
    val clear = TimedMasteryFixture.clear
    val trigger = TimedMasteryFixture.trigger(attacker, target)
    val enemies = setOf(nearby, target)

    fun state(distance: Double = 5.0): CombatState {
        val base = TimedMasteryFixture.state().copy(metric = DistanceMetric.EUCLIDEAN_3D)
        return base.replace(base.fighters.getValue(nearby).copy(point = Point3(distance, 0.0, 0.0)))
            .replace(base.fighters.getValue(target).copy(point = Point3(20.0, 0.0, 0.0)))
            .copy(lines = mapOf((nearby to attacker) to clear))
    }

    fun condition(state: CombatState, id: ActorId, condition: Condition): CombatState {
        val actor = state.fighters.getValue(id)
        return state.replace(actor.copy(conditions = actor.conditions + condition))
    }

    fun attack(state: CombatState, enemies: Set<ActorId>? = this.enemies, path: SightLine = clear, vararg faces: Int): CombatState {
        val rolls = faces.iterator()
        return CombatChecks(CombatRolls(DicePort { rolls.next() })).resolve(state, trigger, Effect.AttackRoll(0, path, enemies))
    }
}
