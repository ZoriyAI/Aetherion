package ai.aetherion.server

import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignRestTest {
    private val sheet = characterInput(ClassBasis.FIGHTER).build(hero(ClassBasis.FIGHTER))
    private val hurt = ActorRuntimeState.fresh(sheet).copy(currentHp = 2, tempHp = 3)

    @Test
    fun shortRestLeavesTheDieToThePlayerAndAdvancesTimeOnlyOnce() {
        val rested = CampaignRest.begin(sheet, hurt, 100, RestKind.SHORT)
        assertEquals(160L, rested.minute)
        assertEquals(2, rested.actor.currentHp)
        assertEquals(listOf(10), rested.actor.availableHitDice)
        assertNull(rested.face)
        var rolls = 0
        val spent = CampaignRest.spend(
            sheet,
            rested.actor,
            rested.minute,
            DicePort { die ->
                rolls++
                assertEquals(10, die.value)
                5
            },
        )
        assertEquals(1, rolls)
        assertEquals(5, spent.face)
        assertEquals(7, spent.healed)
        assertEquals(9, spent.actor.currentHp)
        assertEquals(3, spent.actor.tempHp)
        assertEquals(emptyList<Int>(), spent.actor.availableHitDice)
        assertEquals(160L, spent.minute)
        assertThrows(IllegalArgumentException::class.java) {
            CampaignRest.spend(sheet, spent.actor, spent.minute, DicePort { error("No die remains") })
        }
    }

    @Test
    fun longRestRestoresAllDiceSlotsAndHpAndEnforcesTheSixteenHourBoundary() {
        val mage = characterInput(ClassBasis.WIZARD).build(hero(ClassBasis.WIZARD))
        val before = ActorRuntimeState.fresh(mage).copy(currentHp = 1, tempHp = 5, availableHitDice = emptyList())
        val spent = before.copy(slots = before.slots.map { it.copy(used = it.maximum) })
        val first = CampaignRest.begin(mage, spent, 200, RestKind.LONG)
        assertEquals(680L, first.minute)
        assertEquals(680L, first.actor.lastLongRest)
        assertEquals(mage.maximumHp.value, first.actor.currentHp)
        assertEquals(mage.maximumHp.value - 1, first.healed)
        assertEquals(0, first.actor.tempHp)
        assertEquals(listOf(6), first.actor.availableHitDice)
        assertEquals(listOf(0), first.actor.slots.map { it.used })
        assertThrows(IllegalArgumentException::class.java) {
            CampaignRest.begin(mage, first.actor, 1639, RestKind.LONG)
        }
        val second = CampaignRest.begin(mage, first.actor, 1640, RestKind.LONG)
        assertEquals(2120L, second.minute)
        assertEquals(2120L, second.actor.lastLongRest)
    }

    @Test
    fun pactSlotsRecoverOnShortRestWhileOrdinarySlotsRemainSpent() {
        listOf(ClassBasis.WARLOCK, ClassBasis.WIZARD).forEach { basis ->
            val caster = characterInput(basis).build(hero(basis))
            val fresh = ActorRuntimeState.fresh(caster)
            val spent = fresh.copy(slots = fresh.slots.map { it.copy(used = it.maximum) })
            val next = CampaignRest.begin(caster, spent, 20, RestKind.SHORT)
            val expected = if (basis == ClassBasis.WARLOCK) 0 else 2
            assertEquals(listOf(expected), next.actor.slots.map { it.used })
            assertEquals(fresh.availableHitDice, next.actor.availableHitDice)
        }
    }

    @Test
    fun bothRestsRejectZeroHpAndWrongOwnerAndNegativeTime() {
        val fallen = hurt.copy(
            currentHp = 0,
            conditions = setOf(Condition.UNCONSCIOUS, Condition.PRONE),
            unconsciousFromHp = true,
        )
        RestKind.entries.forEach { kind ->
            assertThrows(IllegalArgumentException::class.java) {
                CampaignRest.begin(sheet, fallen, 100, kind)
            }
            assertThrows(IllegalArgumentException::class.java) {
                CampaignRest.begin(sheet, hurt.copy(hero = "other"), 100, kind)
            }
            assertThrows(IllegalArgumentException::class.java) { CampaignRest.begin(sheet, hurt, -1, kind) }
        }
    }

    @Test
    fun invalidFaceOrUnownedHitDieCannotChangeTheActor() {
        assertThrows(IllegalArgumentException::class.java) { CampaignRest.spend(sheet, hurt, 100, DicePort { 11 }) }
        assertThrows(IllegalArgumentException::class.java) {
            CampaignRest.begin(sheet, hurt.copy(availableHitDice = listOf(8)), 100, RestKind.SHORT)
        }
        assertEquals(2, hurt.currentHp)
        assertEquals(listOf(10), hurt.availableHitDice)
    }

    @Test
    fun longRestPreservesExhaustionWithoutProofThatItsCauseCanRecover() {
        val exhausted = hurt.copy(
            conditions = setOf(Condition.EXHAUSTION),
            conditionInstances = listOf(RuntimeCondition(Condition.EXHAUSTION, "deprivation", 1, null)),
        )
        val next = CampaignRest.begin(sheet, exhausted, 100, RestKind.LONG)
        assertEquals(exhausted.conditionInstances, next.actor.conditionInstances)
        assertTrue(Condition.EXHAUSTION in next.actor.conditions)
    }
}
