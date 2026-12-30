package ai.aetherion.server

import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Real party dispatch owns the pause between beams, concentration interruption and voluntary finish. */
internal class FifthLevelBeamFlowTest : CampaignCastingFixtureTest() {
    private val fixtureDice = DicePort { error("The existing fixture CombatEngine owns its dice") }

    @Test
    fun finalFoeDownRetainsTheUnrolledBeamUntilItsOwnerExplicitlyFinishesTheSpell() {
        val sheet = fifthCaster(ClassBasis.WARLOCK, CampaignSpell.valueOf("ELDRITCH_BLAST"))
        val before = thirdFrame(sheet).withUnit(fighter(target, 1).relocated(point = Point3(30.0, 0.0, 0.0)))
        val field = field(sheet, before)
        faces.addAll(listOf(10, 4))
        val first = field.play(before, "ELDRITCH_BLAST:second", fixtureDice, null, null)
        assertNull(field.outcome(first))
        assertEquals(listOf("END_ELDRITCH_BLAST"), field.legal(first))
        assertThrows(IllegalArgumentException::class.java) { field.play(first, "END_TURN", fixtureDice, null, null) }
        val after = field.play(first, "END_ELDRITCH_BLAST", fixtureDice, null, null)
        assertEquals(EncounterResult.NPC_DOWN, field.outcome(after))
        assertTrue(field.legal(after).isEmpty())
        assertEquals(before.order, after.order)
        assertEquals(listOf(20, 10), thrown)
    }

    @Test
    fun concentrationSaveSuspendsThenRestoresTheChoiceOfSecondBeamWithoutAnotherAction() {
        val sheet = fifthCaster(ClassBasis.WARLOCK, CampaignSpell.valueOf("ELDRITCH_BLAST"))
        val targetUnit = atDistance(30.0)
        val concentrating = targetUnit.tweaked(actor = targetUnit.actor.withMagic(activeConcentrations = listOf(SpellId("spell:bless"))))
        val before = thirdFrame(sheet).withUnit(concentrating)
        val field = field(sheet, before)
        faces.addAll(listOf(10, 4))
        val first = field.play(before, "ELDRITCH_BLAST:second", fixtureDice, null, null)
        assertEquals(listOf("CONCENTRATION_SAVE"), field.legal(first))
        assertEquals(1, first.pendingBeams?.remaining)
        faces.add(20)
        val saved = field.play(first, "CONCENTRATION_SAVE", fixtureDice, null, null)
        assertEquals(listOf("ELDRITCH_BLAST:second", "END_ELDRITCH_BLAST"), field.legal(saved))
        assertFalse("END_TURN" in field.legal(saved))
        faces.add(1)
        val after = field.play(saved, "ELDRITCH_BLAST:second", fixtureDice, null, null)
        assertNull(after.pendingBeams)
        assertTrue("END_TURN" in field.legal(after))
        assertEquals(listOf(20, 10, 20, 20), thrown)
    }

    private fun field(sheet: CharacterSheet, before: CampaignBattleFrame) = PartyField(
        mapOf(sheet.hero to sheet),
        mapOf(sheet.hero to 30),
        CampaignBattleProfile(catalog),
        before.state,
        emptyMap(),
        0,
        emptyMap(),
    ) { engine }
}
