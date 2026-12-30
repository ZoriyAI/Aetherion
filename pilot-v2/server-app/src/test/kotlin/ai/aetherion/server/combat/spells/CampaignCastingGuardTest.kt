package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.SlotCount
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DeathTrack
import ai.aetherion.rules.Pool
import ai.aetherion.rules.SightLine
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignCastingGuardTest : CampaignCastingFixtureTest() {
    @Test
    fun healingWordIncludesSixtyFeetButRejectsBeyondDeadUnknownBlindedAndInvisibleBeforeDice() {
        val spell = CampaignSpell.valueOf("HEALING_WORD")
        val sheet = caster(ClassBasis.CLERIC, spell)
        val before = frame(sheet, atDistance(60.0))
        assertTrue(casting.available(spell, sheet, before, target, enemies))
        val dead = fighter(target, 0).tweaked(death = DeathTrack(dead = true))
        val invalid = listOf(
            frame(sheet, atDistance(65.0)),
            frame(sheet, dead),
            frame(sheet, atDistance(5.0).tweaked(conditions = setOf(Condition.INVISIBLE))),
            before.withUnit(before.state.fighters.getValue(sheet.hero).tweaked(conditions = setOf(Condition.BLINDED))),
            before.copy(state = before.state.copy(lines = emptyMap())),
            before.copy(state = before.state.copy(lines = mapOf((sheet.hero to target) to SightLine(Cover.NONE, true)))),
        )
        invalid.forEach { rejected(spell, sheet, it) }
        rejected(spell, sheet, before, ActorId("missing"))
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun slotBonusActionPreparationAndOneSlotPerTurnGuardsRejectWithoutMutation() {
        val spell = CampaignSpell.valueOf("HEALING_WORD")
        val sheet = caster(ClassBasis.BARD, spell)
        val before = frame(sheet)
        val unit = before.state.fighters.getValue(sheet.hero)
        val exhausted = unit.tweaked(actor = unit.actor.withMagic(slots = unit.actor.slots.map { it.copy(used = SlotCount(1)) }))
        rejected(spell, sheet, before.withUnit(exhausted))
        rejected(spell, sheet, before.withPool(sheet, Pool.BONUS_ACTION, 0))
        rejected(spell, sheet, before.copy(state = before.state.copy(slotCasters = setOf(sheet.hero))))
        rejected(spell, caster(ClassBasis.BARD, spell, selected = false), before)
        rejected(spell, sheet, before.copy(order = before.order.advance()))
        rejected(spell, sheet, before.copy(truce = true))
        rejected(spell, sheet, before.copy(deathSaveDue = true))
        rejected(spell, sheet, before.withUnit(unit.tweaked(conditions = setOf(Condition.INCAPACITATED))))
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun fireBoltIncludesOneHundredTwentyFeetAllowsObscuredKnownTargetAndRejectsInvalidTargetsAndFullHands() {
        val spell = CampaignSpell.valueOf("FIRE_BOLT")
        val sheet = caster(ClassBasis.WIZARD, spell)
        val before = frame(sheet, atDistance(120.0))
        assertTrue(casting.available(spell, sheet, before, target, enemies))
        val obscured = before.copy(state = before.state.copy(lines = mapOf((sheet.hero to target) to SightLine(Cover.NONE, true))))
        assertTrue(casting.available(spell, sheet, obscured, target, enemies))
        rejected(spell, sheet, frame(sheet, atDistance(125.0)))
        rejected(spell, sheet, before, sheet.hero)
        rejected(spell, sheet, before.withPool(sheet, Pool.ACTION, 0))
        val blocked = before.copy(state = before.state.copy(lines = mapOf((sheet.hero to target) to SightLine(Cover.TOTAL, false))))
        rejected(spell, sheet, blocked)
        val club = HeldWeapon("p1", "item:" + "f".repeat(32), "weapon:club", "STR")
        val hands = caster(ClassBasis.CLERIC, CampaignSpell.valueOf("HEALING_WORD"), club, shield = true)
        assertFalse(CampaignCastingTargets(catalog).freeHand(hands))
        val greatclub = HeldWeapon("p1", "item:" + "d".repeat(32), "weapon:greatclub", "STR")
        val occupied = caster(ClassBasis.WIZARD, spell, greatclub)
        rejected(spell, occupied, frame(occupied))
        assertFalse(casting.available(spell, sheet, before, target, emptySet()))
        assertFalse(casting.available(spell, sheet, before, target, enemies + ActorId("missing")))
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun usedSlotDoesNotBlockCantripAndHealingWordDoesNotNeedAnUnusedAction() {
        val healing = caster(ClassBasis.BARD, CampaignSpell.valueOf("HEALING_WORD"))
        val bonusOnly = frame(healing).withPool(healing, Pool.ACTION, 0)
        assertTrue(casting.available(CampaignSpell.valueOf("HEALING_WORD"), healing, bonusOnly, target, enemies))
        val wizard = caster(ClassBasis.WIZARD, CampaignSpell.valueOf("FIRE_BOLT"))
        val before = frame(wizard)
        val spentSlot = before.copy(state = before.state.copy(slotCasters = setOf(wizard.hero)))
        assertTrue(casting.available(CampaignSpell.valueOf("FIRE_BOLT"), wizard, spentSlot, target, enemies))
    }

    private fun rejected(spell: CampaignSpell, sheet: CharacterSheet, frame: CampaignBattleFrame, recipient: ActorId = target) {
        val snapshot = frame.state
        assertFalse(casting.available(spell, sheet, frame, recipient, enemies))
        assertThrows(IllegalArgumentException::class.java) { casting.perform(spell, sheet, frame, recipient, enemies, engine) }
        assertEquals(snapshot, frame.state)
    }
}
