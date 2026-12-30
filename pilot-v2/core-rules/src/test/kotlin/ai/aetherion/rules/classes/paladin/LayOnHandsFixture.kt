package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel

internal object LayOnHandsFixture {
    private val f = DefensiveActionFixture
    val hero = f.hero
    val target = f.enemy
    val other = f.other
    val pool = Resource(Pool.LAY_ON_HANDS)
    val bonus = Resource(Pool.BONUS_ACTION)
    val feature = LayOnHands(CharacterLevel(2))
    val self = TimedMasteryFixture.trigger(hero, hero)
    val touch = TimedMasteryFixture.trigger(hero, target)

    fun state(): CombatState = f.state().copy(lines = mapOf((hero to target) to f.clear))

    fun heal(state: CombatState, points: Int, cleanse: Boolean = false, inCombat: Boolean = true): CombatState =
        feature.apply(f.engine(), state, touch, points, cleanse, inCombat)

    fun poison(state: CombatState, source: ai.aetherion.domain.ActorId = hero): CombatState =
        f.engine().apply(state, TimedMasteryFixture.trigger(source, target), Effect.ApplyCondition(Condition.POISONED))
}
