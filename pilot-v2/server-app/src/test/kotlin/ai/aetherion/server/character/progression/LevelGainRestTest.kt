package ai.aetherion.server

import ai.aetherion.domain.HitPoints
import ai.aetherion.rules.ShortRest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class LevelGainRestTest {
    @Test
    fun onlyBardsBringTheirInspirationRuleIntoRest() {
        ClassBasis.entries.forEach { basis ->
            val sheet = growthSheet(basis)
            val profile = CampaignRestRecovery.profile(sheet, ActorRuntimeState.fresh(sheet))
            assertEquals(basis == ClassBasis.BARD, profile.bardicInspiration != null, basis.name)
            assertEquals(sheet.bardic?.maximum, profile.bardicInspiration?.maximum)
            assertEquals(sheet.bardic?.sides, profile.bardicInspiration?.sides)
        }
    }

    @Test
    fun completedShortRestRecoversBothSecondLevelPactSlotsButNoOrdinarySlotsOrHitDice() {
        ClassBasis.entries.forEach { basis ->
            val original = growthSheet(basis)
            val sheet = growthSheet(basis, LevelGain(null, LevelGain.fixedGain(original)))
            val before = ActorRuntimeState.fresh(sheet).let { actor ->
                actor.copy(currentHp = actor.maxHp - 1, slots = actor.slots.map { it.copy(used = it.maximum) })
            }
            val profile = CampaignRestRecovery.profile(sheet, before)
            val rest = ShortRest.complete(
                sheet.hero,
                HitPoints(before.currentHp),
                HitPoints(before.maxHp),
                sheet.scores.constitution,
                profile.availableHitDice,
                60,
                emptySet(),
            )
            val after = CampaignRestRecovery.shortRest(sheet, before, rest)
            val expected = if (basis == ClassBasis.WARLOCK) before.slots.map { it.copy(used = 0) } else before.slots
            assertEquals(expected, after.slots, basis.name)
            assertEquals(before.currentHp, after.currentHp)
            assertEquals(before.availableHitDice, after.availableHitDice)
        }
    }

    @Test
    fun runtimeBoundaryRejectsExcessDiceImpossibleSlotsAndOverMaximumButAllowsReductions() {
        val sheet = growthSheet(ClassBasis.WIZARD)
        val fresh = ActorRuntimeState.fresh(sheet)
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(availableHitDice = List(CampaignLevels.supported.last + 1) { 6 }) }
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(availableHitDice = listOf(6, 6, 6, 6)).toCombatant(sheet) }
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(availableHitDice = listOf(6, 6, 6)).toCombatant(sheet) }
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(slots = listOf(RuntimeSlot(1, 0, 3, 1))) }
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(slots = listOf(RuntimeSlot(1, 0, 4, 0))) }
        assertThrows(IllegalArgumentException::class.java) { fresh.copy(slots = listOf(RuntimeSlot(1, 0, 3, 0))).toCombatant(sheet) }
        assertThrows(IllegalArgumentException::class.java) {
            fresh.copy(currentHp = fresh.currentHp + 1, maxHp = fresh.maxHp + 1).toCombatant(sheet)
        }
        val reduced = fresh.copy(currentHp = fresh.currentHp - 1, maxHp = fresh.maxHp - 1)
        assertEquals(reduced.maxHp, reduced.toCombatant(sheet).actor.maxHp.value)
    }
}
