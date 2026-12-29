package ai.aetherion.server

import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

internal class ThirdLevelRestTest {
    @Test
    fun shortRestRecoversOnlyPactSlotsAndLongRestRestoresAllThreeHitDiceAndAllSlots() {
        ClassBasis.entries.forEach { basis ->
            val sheet = thirdMagicSheet(basis)
            val fresh = ActorRuntimeState.fresh(sheet)
            val spent = fresh.copy(
                currentHp = 1,
                availableHitDice = emptyList(),
                slots = fresh.slots.map { it.copy(used = it.maximum) },
            )
            val short = CampaignRest.begin(sheet, spent, 0, RestKind.SHORT)
            assertEquals(if (basis == ClassBasis.WARLOCK) 0 else spent.slots.sumOf { it.used }, short.actor.slots.sumOf { it.used })
            assertEquals(1, short.actor.currentHp)
            assertEquals(emptyList<Int>(), short.actor.availableHitDice)
            val long = CampaignRest.begin(sheet, short.actor, short.minute, RestKind.LONG)
            assertEquals(sheet.maximumHp.value, long.actor.currentHp)
            assertEquals(List(3) { sheet.hitDie.value }, long.actor.availableHitDice)
            assertEquals(CharacterLevelSlots.forSheet(sheet), long.actor.slots)
            assertEquals(long.actor, trialJson.readValue(trialJson.writeValueAsString(long.actor), ActorRuntimeState::class.java))
        }
    }

    @Test
    fun thirdLevelWizardCanExplicitlyRecoverOneSecondCircleSlot() {
        val sheet = thirdMagicSheet(ClassBasis.WIZARD)
        val fresh = ActorRuntimeState.fresh(sheet)
        val spent = fresh.copy(slots = fresh.slots.map { it.copy(used = it.maximum) })
        val rest = CampaignRest.begin(sheet, spent, 0, RestKind.SHORT)
        val after = CampaignRest.recoverArcane(sheet, rest.actor, mapOf(SpellCircle(2) to SlotCount(1)))
        assertEquals(listOf(4, 1), after.slots.map { it.used })
        assertEquals(listOf(4, 2), after.slots.map { it.maximum })
    }
}
