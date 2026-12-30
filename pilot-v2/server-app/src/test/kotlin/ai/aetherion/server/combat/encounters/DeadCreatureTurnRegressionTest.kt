package ai.aetherion.server

import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.DailyResistance
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.Feet
import ai.aetherion.domain.FireCone
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.MonsterFacts
import ai.aetherion.domain.MonsterTraits
import ai.aetherion.rules.Counter
import ai.aetherion.rules.CreatureState
import ai.aetherion.rules.DeathTrack
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Effect
import ai.aetherion.rules.InitiativeRoll
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.SaveAbility
import ai.aetherion.rules.TurnOrder
import ai.aetherion.rules.useLegendaryResistance
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class DeadCreatureTurnRegressionTest : CombatFixture() {
    private fun dragon() = run {
        val dragonFacts = MonsterFacts(
            challengeRating = 10.0,
            armorClass = ArmorClass(18),
            hitPoints = HitPoints(100),
            walk = Feet(40),
            swim = null,
            fly = Feet(80),
            traits = MonsterTraits(
                legendary = DailyResistance(3, 4),
                fireCone = FireCone(Feet(30), DifficultyClass(17), DiceCount(8), 5),
            ),
        )
        fighter(target, 0).tweaked(
            death = DeathTrack(dead = true),
            creature = CreatureState(dragonFacts, breathSpent = true, lastStart = 1),
            resources = mapOf(
                Resource(Pool.ACTION) to Counter(0, 1),
                Resource(Pool.REACTION) to Counter(0, 1),
                Resource(Pool.BONUS_ACTION) to Counter(0, 1),
            ),
        )
    }

    @Test
    fun deadCreatureCannotSpendLegendaryResistance() {
        val deadDragon = dragon()
        faces.add(1)
        val failedSave = initial(victim = deadDragon).step(Effect.SavingThrow(0, DifficultyClass(20), SaveAbility.WIS))
        assertThrows(IllegalArgumentException::class.java) {
            failedSave.useLegendaryResistance(target, failedSave.version)
        }
        assertEquals(3, failedSave.fighters.getValue(target).creature?.resistanceLeft)
    }

    @Test
    fun deadCreatureCannotRechargeOrRenewTurnPools() {
        val dead = dragon()
        val order = TurnOrder(listOf(InitiativeRoll(target, 15, 15), InitiativeRoll(source, 10, 10)), index = 0, round = 2)
        val afterStart = order.startTurn(initial(victim = dead), 40.0, DicePort { error("Dead creature must not roll recharge") })
        val unit = afterStart.fighters.getValue(target)
        assertEquals(dead.creature, unit.creature)
        assertEquals(0, unit.resources.getValue(Resource(Pool.BONUS_ACTION)).left)
        assertEquals(0.0, unit.movementLeft)
        assertEquals(0, unit.resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(0, unit.resources.getValue(Resource(Pool.REACTION)).left)
        assertTrue(requireNotNull(unit.creature).breathSpent)
    }
}
