package ai.aetherion.rules

import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PassageMartialTest {
    private val f = TimedMasteryFixture
    private val key = "ART_DEX_DIE"
    private val plain = MeleeOption(f.second, Feet(5), f.clear, 0, WeaponStrike(DamageType.BLUDGEONING, null, 1), 0)
    private val martial = plain.copy(
        attackBonus = 5,
        strike = WeaponStrike(DamageType.BLUDGEONING, DamageDice(DiceCount(1), DieSides(6)), null),
        damageBonus = 3,
    )

    @Test
    fun `bound martial attack spends reaction only and critical doubles dice alone`() {
        for ((faces, damage) in listOf(listOf(12, 4) to 7, listOf(20, 4, 5) to 12)) {
            val engine = PassageEngine(f.engine(*faces.toIntArray()))
            val waiting = engine.begin(f.state(), route())
            val done = engine.answer(waiting, f.second, waiting.state.version, true, martial = key)
            assertTrue(done.completed)
            assertEquals(damage, done.state.impact?.taken)
            val before = waiting.state.fighters.getValue(f.second)
            val after = done.state.fighters.getValue(f.second)
            assertEquals(before.copy(resources = before.resources + (Resource(Pool.REACTION) to Counter(0, 1))), after)
            assertEquals(Point3(15.0, 0.0, 0.0), done.state.fighters.getValue(f.target).point)
        }
    }

    @Test
    fun `mixed unknown stale or wrong-reactor choices fail before dice or resources`() {
        val engine = PassageEngine(f.engine())
        val waiting = engine.begin(f.state(), route())
        fun rejected(answer: () -> PassageProgress) = assertThrows(IllegalArgumentException::class.java) { answer() }
        rejected { engine.answer(waiting, f.second, waiting.state.version, false, martial = key) }
        rejected { engine.answer(waiting, f.second, waiting.state.version, true, true, martial = key) }
        rejected { engine.answer(waiting, f.second, waiting.state.version, true, twoHands = true, martial = key) }
        rejected { engine.answer(waiting, f.second, waiting.state.version, true, weaponMastery = WeaponMastery.SLOW, martial = key) }
        rejected { engine.answer(waiting, f.second, waiting.state.version, true, onWeaponHit = { s, _ -> s }, martial = key) }
        rejected { engine.answer(waiting, f.second, waiting.state.version, true, sneak = SneakAttack(1, emptySet()), martial = key) }
        rejected { engine.answer(waiting, f.second, waiting.state.version, true, martial = "ART_UNKNOWN") }
        rejected { engine.answer(waiting, f.second, waiting.state.version - 1, true, martial = key) }
        rejected { engine.answer(waiting, f.first, waiting.state.version, true, martial = key) }
        assertEquals(1, waiting.state.fighters.getValue(f.second).resources.getValue(Resource(Pool.REACTION)).left)
    }

    @Test
    fun `caller cannot change the bound grant after begin`() {
        val grants = mutableMapOf(key to martial)
        val engine = PassageEngine(f.engine(12, 4))
        val waiting = engine.begin(f.state(), route(grants))
        grants[key] = plain
        val done = engine.answer(waiting, f.second, waiting.state.version, true, martial = key)
        assertEquals(7, done.state.impact?.taken)
    }

    @Test
    fun `each bound attack must cross its own visible reach`() {
        val engine = PassageEngine(f.engine())
        val options = mapOf(key to martial.copy(reach = Feet(10)))
        val waiting = engine.begin(f.state(), route(options))
        assertThrows(IllegalArgumentException::class.java) {
            engine.answer(waiting, f.second, waiting.state.version, true, martial = key)
        }
        val blind = mapOf(key to martial.copy(sight = f.clear.copy(obscured = true)))
        val hidden = engine.begin(f.state(), route(blind))
        assertThrows(IllegalArgumentException::class.java) {
            engine.answer(hidden, f.second, hidden.state.version, true, martial = key)
        }
    }

    private fun route(grants: Map<String, MeleeOption> = mapOf(key to martial)): Passage = Passage(
        f.target,
        f.trigger(f.target, f.target).turn,
        Travel.Walk,
        listOf(PassageStep(Point3(15.0, 0.0, 0.0), false, listOf(plain.copy(martialOptions = grants)))),
    )
}
