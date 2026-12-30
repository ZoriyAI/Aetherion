package ai.aetherion.server

import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Skill
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class LevelGainRuntimeTest {
    @Test
    fun advancementPreservesWoundsMaximumReductionAndEverySpentResourceForAllClasses() {
        ClassBasis.entries.forEach { basis ->
            val sheet = growthSheet(basis)
            val gain = LevelGain.award(sheet, false, DicePort { error("Unexpected roll") })
            val before = spentActor(sheet)
            val after = gain.apply(sheet, before)
            val advanced = growthSheet(basis, gain)
            assertEquals(
                before.copy(
                    currentHp = before.currentHp + gain.gain,
                    maxHp = before.maxHp + gain.gain,
                    availableHitDice = listOf(sheet.hitDie.value),
                    slots = CharacterLevelSlots.forSheet(advanced).map { it.copy(used = before.slots.single().used) },
                    resources = before.resources + when (basis) {
                        ClassBasis.FIGHTER -> listOf(RuntimePool(Pool.ACTION_SURGE, 1, 1))
                        ClassBasis.MONK -> listOf(RuntimePool(Pool.FOCUS, 2, 2))
                        ClassBasis.PALADIN -> listOf(RuntimePool(Pool.LAY_ON_HANDS, 10, 10))
                        else -> emptyList()
                    },
                ),
                after,
            )
            assertEquals(before.maxHp - before.currentHp, after.maxHp - after.currentHp)
            assertEquals(advanced.maximumHp.value - 1, after.maxHp)
            assertEquals(after.currentHp, after.toCombatant(advanced).actor.hp.value)
            assertEquals(sheet.skills().bonus(Skill.ATHLETICS), advanced.skills().bonus(Skill.ATHLETICS))
        }
    }

    @Test
    fun unspentHitDieAndConcentrationSurviveTheGain() {
        val sheet = growthSheet(ClassBasis.WIZARD)
        val before = ActorRuntimeState.fresh(sheet).copy(concentration = "bless")
        val gain = LevelGain.award(sheet, true, DicePort { 1 })
        val after = gain.apply(sheet, before)
        assertEquals(listOf(6, 6), after.availableHitDice)
        assertEquals("bless", after.concentration)
        assertEquals(before.resources, after.resources)
    }

    @Test
    fun freshSecondLevelHasExactClassSlotsAndHitDice() {
        val counts = listOf(0, 3, 3, 3, 0, 0, 2, 2, 0, 3, 2, 3)
        ClassBasis.entries.forEachIndexed { index, basis ->
            val original = growthSheet(basis)
            val sheet = growthSheet(basis, LevelGain(null, LevelGain.fixedGain(original)))
            val fresh = ActorRuntimeState.fresh(sheet)
            assertEquals(List(2) { sheet.hitDie.value }, fresh.availableHitDice)
            assertEquals(counts[index], fresh.slots.sumOf { it.maximum }, basis.name)
            assertEquals(if (basis == ClassBasis.WARLOCK) 2 else 0, fresh.slots.sumOf { it.shortRestRecovery })
            assertEquals(sheet.maximumHp.value, fresh.toCombatant(sheet).actor.maxHp.value)
            assertEquals(List(2) { sheet.hitDie }, CampaignRestRecovery.profile(sheet, fresh).allHitDice)
        }
    }

    @Test
    fun oldSheetRejectsSecondLevelStateAndMismatchedIdentityOrHitDie() {
        ClassBasis.entries.forEach { basis ->
            val sheet = growthSheet(basis)
            val fresh = ActorRuntimeState.fresh(sheet)
            val gain = LevelGain(null, LevelGain.fixedGain(sheet))
            val after = gain.apply(sheet, fresh)
            assertThrows(IllegalArgumentException::class.java) { after.toCombatant(sheet) }
            assertThrows(IllegalArgumentException::class.java) { gain.apply(sheet, fresh.copy(hero = "other")) }
            val otherDie = if (sheet.hitDie.value == 6) 8 else 6
            assertThrows(IllegalArgumentException::class.java) { gain.apply(sheet, fresh.copy(availableHitDice = listOf(otherDie))) }
        }
    }

    private fun spentActor(sheet: CharacterSheet): ActorRuntimeState = ActorRuntimeState.fresh(sheet).copy(
        currentHp = sheet.maximumHp.value - 3,
        maxHp = sheet.maximumHp.value - 1,
        tempHp = 7,
        conditions = setOf(Condition.FRIGHTENED),
        slots = CharacterLevelSlots.forSheet(sheet).map { it.copy(used = it.maximum) },
        resources = listOf(Pool.ACTION, Pool.BONUS_ACTION, Pool.REACTION).map { RuntimePool(it, 0, 1) },
        movementLeft = 5.0,
        point = RuntimePoint(2.0, 3.0, 4.0),
        availableHitDice = emptyList(),
        lastLongRest = 80,
    )
}
