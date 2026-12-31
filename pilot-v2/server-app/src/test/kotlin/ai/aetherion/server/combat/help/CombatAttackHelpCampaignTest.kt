package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

/** D&D 2024 Help uses one Action and lends one ally attack Advantage until the helper's next turn. */
internal class CombatAttackHelpCampaignTest : CombatAttackHelpFixture() {
    @ParameterizedTest
    @ValueSource(ints = [2, 3])
    fun helpSurvivesSharedPhoneHandoffSaveAndReplayAndSpendsOnlyTheHelpersAction(count: Int) {
        assertTrue(help in legal(beginHelpParty(count)))
        val ally = saved().actors.getValue("p2")
        val retry = cmd(CampaignVerb.BATTLE, mapOf("order" to help))
        val helped = order(help)
        assertHelp(helped)
        assertEquals(0, left("p1", Pool.ACTION))
        assertEquals(1, left("p1", Pool.BONUS_ACTION))
        assertEquals(1, left("p1", Pool.REACTION))
        assertEquals(ally, saved().actors.getValue("p2"))
        assertEquals(emptyList<Any>(), battle(helped)["dice"])
        assertEquals(help, requireNotNull(saved().party).decisions.last().key)
        assertEquals(helped, run(retry))
        assertReplay(helped)
        rejectOrder(help)
        order("END_TURN")
        val handed = reveal("p2")
        assertHelp(handed)
        assertReplay(handed)
    }

    @Test
    fun onlyTheFirstAllyAttackConsumesAdvantageEvenWhenItMissesAndReplayKeepsTheFaces() {
        beginHelpParty(3)
        order(help)
        order("END_TURN")
        reveal("p2")
        faces.addAll(listOf(1, 2))
        val retry = cmd(CampaignVerb.BATTLE, mapOf("order" to "STRIKE:$enemy"))
        val missed = order("STRIKE:$enemy")
        assertEquals(false, battle(missed)["hit"])
        assertEquals(listOf(1, 2), battle(missed)["dice"])
        assertEquals(listOf(20, 20), requireNotNull(saved().party).decisions.last().rolls.map { it.sides })
        assertEquals(emptyList<Any>(), helps(missed))
        assertEquals(missed, run(retry))
        assertReplay(missed)
        order("END_TURN")
        reveal("p3")
        faces.add(1)
        val ordinary = order("STRIKE:$enemy")
        assertEquals(listOf(1), battle(ordinary)["dice"])
        assertEquals(listOf(20), requireNotNull(saved().party).decisions.last().rolls.map { it.sides })
        assertReplay(ordinary)
    }

    @Test
    fun unusedHelpExpiresAtTheHelpersNextTurnRatherThanAtTheAllysTurn() {
        beginHelpParty()
        order(help)
        order("END_TURN")
        assertHelp(reveal("p2"))
        assertHelp(order("END_TURN"))
        npc("END_TURN")
        val returned = reveal("p1")
        assertEquals(emptyList<Any>(), helps(returned))
        assertEquals(1, left("p1", Pool.ACTION))
        assertTrue(help in legal(returned))
        assertReplay(returned)
    }

    @Test
    fun invalidIdentityAndMalformedHelpOrdersAreRejectedBeforeSpendingOrRolling() {
        beginHelpParty()
        listOf("HELP_ATTACK:p1", "HELP_ATTACK:p2", "HELP_ATTACK:resident:second", "HELP_ATTACK", "HELP_ATTACK:")
            .forEach(::rejectOrder)
        assertEquals(1, left("p1", Pool.ACTION))
        assertTrue(help in legal())
        assertTrue(faces.isEmpty())
    }

    @Test
    fun movingBeyondFiveFeetRemovesHelpWithoutSpendingTheAction() {
        beginHelpParty()
        order("RETREAT:$enemy")
        npc("DECLINE")
        val away = run()
        assertEquals(10, battle(away)["distance"])
        assertFalse(help in legal(away))
        rejectOrder(help)
        assertEquals(1, left("p1", Pool.ACTION))
        assertReplay(away)
    }

    @Test
    fun twoOpponentsDoNotCountAsAnAllyForTheOnlyHero() {
        assemble(1)
        // Both opponents share one initiative roll.
        faces.addAll(listOf(20, 1))
        val alone = invite("resident:second")
        assertFalse(legal(alone).any { it.toString().startsWith("HELP_ATTACK:") })
        rejectOrder(help)
        assertEquals(1, left("p1", Pool.ACTION))
        assertReplay(alone)
    }
}
