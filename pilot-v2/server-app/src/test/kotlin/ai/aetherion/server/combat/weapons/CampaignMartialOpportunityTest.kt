package ai.aetherion.server

import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignMartialOpportunityTest : CombatFixture() {
    private val sheet = characterInput(ClassBasis.MONK).copy(
        strength = 10,
        dexterity = 14,
        armor = null,
        shield = false,
    ).build(TrialHero("p1", "Ритм", ClassBasis.MONK, "Незнакомый берег"))
    private val battle = CampaignBattle(
        catalog,
        DicePort { die ->
            thrown.add(die.value)
            faces.removeFirst()
        },
    )

    @Test
    fun explicitMartialReactionReplaysWithItsSelectedDexterityAndDie() {
        faces.addAll(listOf(20, 1))
        val start = battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
        val npc = battle.act(sheet, start.journal, BattleOrder.END_TURN)
        val waiting = battle.act(sheet, npc.journal, BattleOrder.RETREAT)
        assertTrue("ACCEPT_ART_DEX_DIE" in (waiting.view.getValue("legal") as List<*>))
        val saved = trialJson.readValue(trialJson.writeValueAsBytes(waiting.journal), BattleJournal::class.java)
        faces.addAll(listOf(8, 1))
        val done = battle.act(sheet, saved, BattleOrder.valueOf("ACCEPT_ART_DEX_DIE"))
        assertFalse(done.reaction)
        assertEquals(true, done.view["hit"])
        assertEquals(3, done.view["damage"])
        assertEquals(10, done.view["distance"])
        val before = waiting.actor.resources.associateBy { it.pool }
        val after = done.actor.resources.associateBy { it.pool }
        assertEquals(0, after.getValue(Pool.REACTION).left)
        assertEquals(before - Pool.REACTION, after - Pool.REACTION)
        assertEquals(listOf(20, 20, 20, 6), thrown)
        val reconstructed = CampaignBattle(catalog, DicePort { error("Replay must use recorded dice") })
        val restored = trialJson.readValue(trialJson.writeValueAsBytes(done.journal), BattleJournal::class.java)
        assertEquals(done, reconstructed.resume(sheet, restored))
        assertThrows(IllegalArgumentException::class.java) {
            battle.act(sheet, done.journal, BattleOrder.valueOf("ACCEPT_ART_DEX_DIE"))
        }
        assertEquals(listOf(20, 20, 20, 6), thrown)
    }
}
