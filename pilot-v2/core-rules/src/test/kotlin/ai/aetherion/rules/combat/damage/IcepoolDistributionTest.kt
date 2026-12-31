package ai.aetherion.rules

import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Offline comparison with Icepool. The fixture holds exact frequencies, not sampled rolls or game content. */
internal class IcepoolDistributionTest {
    private val expected = requireNotNull(javaClass.getResourceAsStream("/math/icepool.tsv")).bufferedReader().useLines { rows ->
        rows.map { it.split('\t') }.groupBy { it.first() }.mapValues { (_, bins) ->
            bins.associate { it[1].toInt() to it[2].toInt() }.also { check(it.size == bins.size) }
        }
    }

    @Test
    fun allFacesAndDamageTotalsAgreeWithIndependentDistributions() {
        val actual = mutableMapOf<String, Map<Int, Int>>()
        val advantage = Modifier.Advantage
        val disadvantage = Modifier.Disadvantage
        actual["d20"] = checkFaces(1, emptyList())
        actual["advantage"] = checkFaces(2, listOf(advantage))
        actual["disadvantage"] = checkFaces(2, listOf(disadvantage))
        actual["cancel"] = checkFaces(1, listOf(advantage, disadvantage))
        DamageDiceRule.entries.forEach { style -> actual.putAll(damageCases(style)) }
        assertEquals(expected, actual)
    }

    private fun damageCases(style: DamageDiceRule) = buildMap {
        for (count in listOf(2, 4)) {
            for (bonus in listOf(0, 3)) {
                put("${style.name}_${count}d6_$bonus", damageFaces(count, style, count == 4, bonus))
            }
        }
    }

    private fun checkFaces(count: Int, modifiers: List<Modifier>) =
        histogram(20, count) { port -> CombatRolls(port).score(modifiers, 0).first }

    private fun damageFaces(count: Int, style: DamageDiceRule, critical: Boolean, bonus: Int): Map<Int, Int> {
        val fixture = TimedMasteryFixture
        val target = fixture.state().fighters.getValue(fixture.target)
        val weapon = WeaponStrike(DamageType.SLASHING, DamageDice(DiceCount(2), DieSides(6)), null)
        val damage = Effect.DealDamage(weapon, bonus, DamageBasis.ATTACK, damageDiceRule = style)
        return histogram(6, count) { port -> DamageRules(port).apply(target, damage, critical, false).second.rolled }
    }

    /** Every input must consume precisely the expected number and kind of dice. */
    private fun histogram(sides: Int, count: Int, action: (DicePort) -> Int): Map<Int, Int> {
        val inputs = (1..count).fold(listOf(emptyList<Int>())) { sequences, _ ->
            sequences.flatMap { prefix -> (1..sides).map { prefix + it } }
        }
        return inputs.groupingBy { faces ->
            val stream = faces.iterator()
            val port = DicePort { die ->
                check(die.value == sides)
                stream.next()
            }
            action(port).also { check(!stream.hasNext()) }
        }.eachCount()
    }
}
