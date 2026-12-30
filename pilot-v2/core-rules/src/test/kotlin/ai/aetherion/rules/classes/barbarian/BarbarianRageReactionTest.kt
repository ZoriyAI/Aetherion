package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class BarbarianRageReactionTest {
    private val f = DefensiveActionFixture

    @Test
    fun `opportunity attack uses selected strength alternative and two handed grip without extra rage stock`() {
        for ((alternative, twoHands, fixed) in listOf(Triple(false, false, 1), Triple(true, false, 3), Triple(true, true, 5))) {
            val rage = BarbarianRage(CharacterLevel(1))
            val active = f.start(rage.start(f.state(), f.hero, false), f.enemy)
            val order = route()
            val engine = PassageEngine(if (alternative) f.engine(12, fixed) else f.engine(12))
            val waiting = engine.begin(active, order)
            val done = engine.answer(
                waiting,
                f.hero,
                waiting.state.version,
                true,
                useAlternative = alternative,
                twoHands = twoHands,
            )
            assertTrue(done.completed)
            assertEquals(fixed + 2, done.state.impact?.taken)
            assertEquals(Counter(1, 2), rage.uses(done.state.fighters.getValue(f.hero)))
        }
    }

    private fun route(): Passage = Passage(
        f.enemy,
        f.self.turn,
        Travel.Walk,
        listOf(PassageStep(Point3(10.0, 0.0, 0.0), false, listOf(options()))),
    )

    private fun options(): MeleeOption {
        val plain = MeleeOption(
            f.hero,
            Feet(5),
            f.clear,
            0,
            WeaponStrike(DamageType.BLUDGEONING, null, 1),
            0,
            attackAbility = CheckAbility.STR,
        )
        val weapon = plain.copy(
            strike = WeaponStrike(DamageType.SLASHING, DamageDice(DiceCount(1), DieSides(6)), null),
            twoHandedStrike = WeaponStrike(DamageType.SLASHING, DamageDice(DiceCount(1), DieSides(8)), null),
        )
        return plain.copy(alternative = weapon)
    }
}
