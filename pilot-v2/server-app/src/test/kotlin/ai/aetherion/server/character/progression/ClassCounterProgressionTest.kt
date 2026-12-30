package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

internal class ClassCounterProgressionTest {
    @Test
    fun `historical absent counters acquire growing stocks and retain unchanged lazy stocks`() {
        for (level in 1..3) {
            ClassBasis.entries.forEach { basis ->
                val sheet = sheet(basis, level)
                val actor = ActorRuntimeState.fresh(sheet)
                val previous = maxima(sheet, sheet.level.value)
                val expected = maxima(sheet).filter { (pool, maximum) -> previous[pool] != maximum }
                    .map { (pool, maximum) -> RuntimePool(pool, maximum, maximum) }
                val after = ClassResourceProgression.advance(actor, sheet, sheet.scores)
                assertEquals(actor.resources + expected, after, "$basis from level $level")
                assertEquals(3, actor.resources.size, "Reading progression must not mutate the original")
            }
        }
    }

    @Test
    fun `every expenditure survives growth including exhausted and untouched class stock`() {
        for (level in 1..3) {
            ClassBasis.entries.forEach { basis ->
                val sheet = sheet(basis, level)
                val fresh = ActorRuntimeState.fresh(sheet)
                val funded = fresh.withClassCounters(sheet)
                checkBalances(funded, sheet)
            }
        }
    }

    private fun checkBalances(funded: ActorRuntimeState, sheet: CharacterSheet) {
        funded.resources.filter { it.pool !in actionPools }.forEach { stock -> checkStockBalances(funded, sheet, stock) }
    }

    private fun checkStockBalances(funded: ActorRuntimeState, sheet: CharacterSheet, stock: RuntimePool) {
        for (left in 0..stock.maximum) {
            val spent = funded.copy(resources = funded.resources.map { if (it == stock) it.copy(left = left) else it })
            val after = ClassResourceProgression.advance(spent, sheet, sheet.scores)
            val next = after.single { it.pool == stock.pool }
            val maximum = maxima(sheet).getValue(stock.pool)
            assertEquals(maximum, next.maximum, "${sheet.basis} ${stock.pool}")
            assertEquals(stock.maximum - left, next.maximum - next.left, "${sheet.basis} ${stock.pool}")
            assertEquals(spent.resources.filter { it.pool in actionPools }, after.filter { it.pool in actionPools })
        }
    }

    @Test
    fun `fighter gains action surge at second level and cannot recover its spent use at third`() {
        val first = sheet(ClassBasis.FIGHTER, 1)
        val actor = ActorRuntimeState.fresh(first).copy(
            resources = ActorRuntimeState.fresh(first).resources + RuntimePool(Pool.SECOND_WIND, 0, 2),
        )
        val second = ClassResourceProgression.advance(actor, first, first.scores)
        assertEquals(RuntimePool(Pool.SECOND_WIND, 0, 2), second.single { it.pool == Pool.SECOND_WIND })
        assertEquals(RuntimePool(Pool.ACTION_SURGE, 1, 1), second.single { it.pool == Pool.ACTION_SURGE })
        val spent = ActorRuntimeState.fresh(sheet(ClassBasis.FIGHTER, 2)).copy(
            resources = second.map { if (it.pool == Pool.ACTION_SURGE) it.copy(left = 0) else it },
        )
        val secondSheet = sheet(ClassBasis.FIGHTER, 2)
        assertEquals(spent.resources, ClassResourceProgression.advance(spent, secondSheet, secondSheet.scores))
    }

    @Test
    fun `advancement never restores action economy or a spent arcane recovery`() {
        val sheet = sheet(ClassBasis.WIZARD, 2)
        val actor = ActorRuntimeState.fresh(sheet).copy(
            resources = actionPools.map { RuntimePool(it, 0, 1) } + RuntimePool(Pool.ARCANE_RECOVERY, 0, 1),
        )
        assertEquals(actor.resources, ClassResourceProgression.advance(actor, sheet, sheet.scores))
    }

    private fun sheet(basis: ClassBasis, level: Int): CharacterSheet {
        val first = growthSheet(basis)
        if (level == 1) return first
        val dice = DicePort { error("Fixed gain must not roll") }
        val gain = LevelGain.award(first, false, dice)
        val second = growthSheet(basis, gain)
        if (level == 2) return second
        val third = ThirdLevelGain.award(second, HeroSubclass.forClass(basis), false, dice)
        return growthSheet(basis, gain.copy(third = third))
    }

    /** SRD 5.2.1 pp28,31–32,47–48,50,53–54; independent target-level assertions. */
    private fun maxima(sheet: CharacterSheet, level: Int = sheet.level.value + 1): Map<Pool, Int> = when (sheet.basis) {
        ClassBasis.BARBARIAN -> mapOf(Pool.RAGE to if (level < 3) 2 else 3)
        ClassBasis.MONK -> if (level < 2) emptyMap() else mapOf(Pool.FOCUS to level)
        ClassBasis.PALADIN -> mapOf(Pool.LAY_ON_HANDS to level * 5)
        ClassBasis.FIGHTER -> fighterMaxima(level)
        ClassBasis.BARD -> mapOf(Pool.BARDIC_INSPIRATION to maxOf(1, sheet.abilityModifier(ai.aetherion.rules.CheckAbility.CHA)))
        else -> emptyMap()
    }

    private fun fighterMaxima(level: Int): Map<Pool, Int> =
        if (level < 2) mapOf(Pool.SECOND_WIND to 2) else mapOf(Pool.SECOND_WIND to (if (level == 4) 3 else 2), Pool.ACTION_SURGE to 1)

    private val actionPools = setOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION)
}
