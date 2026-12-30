package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.InitiativeRoll
import ai.aetherion.rules.SpellRider
import ai.aetherion.rules.TurnOrder
import ai.aetherion.rules.applySpellRider
import ai.aetherion.rules.walkingSpeed
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

/** Party initiative must advance spell clocks even when an incapacitated participant receives no playable turn. */
internal class SkippedCantripTurnTest : DeathSaveMovementFixture() {
    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun skippedStableOrDeadTurnExpiresOnlyItsOwnCantripRiders(dead: Boolean) {
        val frame = downedHero(dead)
        val order = initiative()
        val roster = frame.state.copy(fighters = frame.state.fighters + (source to fighter(source)))
        val started = order.startTurn(roster, profile.npcSpeed.toDouble())
        val affected = started
            .applySpellRider(sheet.hero, profile.npc, SpellRider.RAY_OF_FROST)
            .applySpellRider(profile.npc, sheet.hero, SpellRider.SHOCKING_GRASP)
            .applySpellRider(profile.npc, source, SpellRider.RAY_OF_FROST)
            .applySpellRider(sheet.hero, profile.npc, SpellRider.SHOCKING_GRASP)
        val retained = affected.spellRiders.filterTo(mutableSetOf()) {
            (it.rider == SpellRider.RAY_OF_FROST && it.source == profile.npc) ||
                (it.rider == SpellRider.SHOCKING_GRASP && it.target == profile.npc)
        }
        assertEquals(4, affected.spellRiders.size)
        assertEquals(2, retained.size)
        assertEquals(20.0, affected.walkingSpeed(profile.npc, 30.0))
        val rollsBefore = thrown.toList()
        val noDice = DicePort { error("Crossing a skipped participant must not roll dice") }
        val advanced = turns(sheet).advance(CampaignBattleFrame(affected, order), noDice)

        assertEquals(source, advanced.order.current)
        assertFalse(advanced.deathSaveDue)
        assertEquals(retained, advanced.state.spellRiders)
        assertEquals(30.0, advanced.state.walkingSpeed(profile.npc, 30.0))
        assertEquals(20.0, advanced.state.walkingSpeed(source, 30.0))
        assertEquals(frame.state.fighters.getValue(sheet.hero).actor, advanced.state.fighters.getValue(sheet.hero).actor)
        assertEquals(frame.state.fighters.getValue(sheet.hero).death, advanced.state.fighters.getValue(sheet.hero).death)
        assertEquals(frame.state.fighters.getValue(sheet.hero).resources, advanced.state.fighters.getValue(sheet.hero).resources)
        assertEquals(rollsBefore, thrown)
        assertTrue(faces.isEmpty())
        assertEquals(4, affected.spellRiders.size)
    }

    private fun downedHero(dead: Boolean): CampaignBattleFrame {
        var downed = fallen(party = true)
        repeat(if (dead) 2 else 3) { downed = save(downed, party = true, face = if (dead) 1 else 10) }
        val skipped = downed.state.fighters.getValue(sheet.hero)
        assertEquals(dead, skipped.death.dead)
        assertEquals(!dead, skipped.death.stable)
        assertEquals(0, skipped.actor.hp.value)
        return downed
    }

    private fun initiative() = TurnOrder(
        listOf(
            InitiativeRoll(profile.npc, 20, 20),
            InitiativeRoll(sheet.hero, 10, 10),
            InitiativeRoll(source, 1, 1),
        ),
    )
}
