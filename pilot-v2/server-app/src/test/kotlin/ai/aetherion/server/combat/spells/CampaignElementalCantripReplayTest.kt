package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.canMakeOpportunityAttack
import ai.aetherion.rules.walkingSpeed
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

/** Real SQLite operation replay must reconstruct riders without fresh dice, payment or a new save field. */
internal class CampaignElementalCantripReplayTest : CampaignCantripFixture() {
    @Test
    fun wizardRayOfFrostReopensItsSlowedTargetAndReplaysItsExactAdjacentAttack() {
        start(ClassBasis.WIZARD, CampaignSpell.valueOf("RAY_OF_FROST"))
        val result = assertReplay(CampaignSpell.valueOf("RAY_OF_FROST"), listOf(19, 18, 2), listOf(20, 20, 8), 2)
        assertEquals(true, battleView(result)["hit"])
        assertFalse(battleView(result).containsKey("spellSave"))
        assertEquals(riders(CampaignSpell.valueOf("RAY_OF_FROST")), battleView(result)["spellRiders"])
        val frame = restoredFrame()
        val victim = ActorId(target)
        assertEquals(20.0, frame.state.walkingSpeed(victim, 30.0))
        val victimsOrder = frame.order.advance()
        val victimsTurn = victimsOrder.startTurn(frame.state, 30.0)
        assertEquals(20.0, victimsTurn.walkingSpeed(victim, 30.0))
        assertEquals(30.0, victimsOrder.advance().startTurn(victimsTurn, 30.0).walkingSpeed(victim, 30.0))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun sorcererShockingGraspReopensOpportunitySuppressionWhileKeepingOtherReactions() {
        start(ClassBasis.SORCERER, CampaignSpell.valueOf("SHOCKING_GRASP"))
        val result = assertReplay(CampaignSpell.valueOf("SHOCKING_GRASP"), listOf(19, 2), listOf(20, 8), 2)
        assertEquals(true, battleView(result)["hit"])
        assertFalse(battleView(result).containsKey("spellSave"))
        assertEquals(riders(CampaignSpell.valueOf("SHOCKING_GRASP")), battleView(result)["spellRiders"])
        val frame = restoredFrame()
        val victim = ActorId(target)
        assertFalse(frame.state.canMakeOpportunityAttack(victim))
        assertEquals(1, frame.state.fighters.getValue(victim).resources.getValue(Resource(Pool.REACTION)).left)
        assertEquals(30.0, frame.state.walkingSpeed(victim, 30.0))
        assertTrue(frame.order.advance().startTurn(frame.state, 30.0).canMakeOpportunityAttack(victim))
        assertTrue(faces.isEmpty())
    }

    private fun riders(spell: CampaignSpell) = listOf(mapOf("source" to "p1", "target" to target, "spell" to spell.id))

    /** CampaignBattle reconstructs the committed journal with a dice port that rejects every fresh roll. */
    private fun restoredFrame(): CampaignBattleFrame {
        val game = saved()
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        return SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            CampaignBattle(catalog, DicePort { error("A saved cantrip must use its recorded faces") })
                .group.resume(game, requireNotNull(game.party)).frame
        }
    }
}
