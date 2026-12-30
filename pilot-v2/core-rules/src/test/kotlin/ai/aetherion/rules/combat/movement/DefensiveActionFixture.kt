package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3

internal object DefensiveActionFixture {
    private val f = TimedMasteryFixture
    val hero = f.first
    val enemy = f.second
    val other = f.target
    val clear = f.clear
    val self = f.trigger(hero, hero)
    val attack = f.trigger(enemy, hero)

    fun state(speed: Double = 30.0): CombatState {
        val base = f.state()
        val fighters = base.fighters.mapValues { (_, unit) ->
            val actions = listOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION)
            unit.copy(resources = actions.associate { Resource(it) to Counter(1, 1) })
        }
        return start(base.copy(fighters = fighters), hero, speed)
    }

    fun start(state: CombatState, actor: ActorId, speed: Double = 30.0): CombatState =
        TurnOrder(listOf(InitiativeRoll(actor, 10, 10))).startTurn(state, speed)

    fun engine(vararg faces: Int) = f.engine(*faces)

    fun dodge(state: CombatState = state(), speed: Double = 30.0) = engine().dodge(state, self, speed)

    fun condition(state: CombatState, type: Condition, apply: Boolean): CombatState {
        val effect = if (apply) Effect.ApplyCondition(type) else Effect.RemoveCondition(type)
        return engine().apply(state, attack, effect)
    }

    fun move(state: CombatState, feet: Double): CombatState {
        val point = state.fighters.getValue(hero).point
        return engine().apply(state, self, Effect.MoveActor(Point3(point.x + feet, point.y, point.z)))
    }
}
