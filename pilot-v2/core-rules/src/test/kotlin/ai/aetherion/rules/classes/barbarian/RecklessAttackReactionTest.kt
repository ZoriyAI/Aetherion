package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class RecklessAttackReactionTest {
    private val f = DefensiveActionFixture

    @Test
    fun `strength opportunity attack retains advantage until the next own turn`() {
        val attack = f.self.copy(target = f.enemy)
        val declared = f.engine(12, 19).apply(
            f.state(),
            attack,
            Effect.AttackRoll(0, f.clear, attackAbility = CheckAbility.STR, reckless = true),
        )
        val enemyTurn = f.start(declared, f.enemy)
        val option = MeleeOption(
            f.hero,
            Feet(5),
            f.clear,
            0,
            WeaponStrike(DamageType.BLUDGEONING, null, 1),
            0,
            attackAbility = CheckAbility.STR,
        )
        val order = Passage(
            f.enemy,
            f.self.turn,
            Travel.Walk,
            listOf(PassageStep(Point3(10.0, 0.0, 0.0), false, listOf(option))),
        )
        val engine = PassageEngine(f.engine(2, 19))
        val waiting = engine.begin(enemyTurn, order)
        val done = engine.answer(waiting, f.hero, waiting.state.version, true)
        assertTrue(done.completed)
        assertEquals(1, done.state.impact?.taken)
        assertTrue(done.state.isReckless(f.hero))
        assertEquals(0, done.state.fighters.getValue(f.hero).resources.getValue(Resource(Pool.REACTION)).left)
    }
}
