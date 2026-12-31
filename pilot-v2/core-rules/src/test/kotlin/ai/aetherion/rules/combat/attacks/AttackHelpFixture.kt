package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3

internal object AttackHelpFixture {
    private val f = DefensiveActionFixture
    val helper = f.hero
    val enemy = f.enemy
    val ally = f.other
    val side = setOf(helper, ally)
    val trigger = TimedMasteryFixture.trigger(helper, enemy)
    val attack = TimedMasteryFixture.trigger(ally, enemy)
    val clear = f.clear

    fun state(): CombatState = f.state()
    fun engine(vararg faces: Int) = f.engine(*faces)
    fun helped(state: CombatState = state()): CombatState = engine().helpAttack(state, trigger, side)
    fun start(state: CombatState, actor: ActorId): CombatState = f.start(state, actor)

    fun relocate(state: CombatState, actor: ActorId, point: Point3): CombatState =
        state.replace(state.fighters.getValue(actor).copy(point = point))

    fun roll(state: CombatState, trigger: Trigger = attack, vararg faces: Int): CombatState =
        engine(*faces).apply(state, trigger, Effect.AttackRoll(0, clear))
}
