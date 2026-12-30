package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

/** A class-feature correction must never retroactively add damage, infer a missing roll or invalidate a paid older action. */
internal class CampaignDamageHistoryTest : CampaignCantripFixture() {
    private val catalog by lazy {
        SqliteCatalogAdapter(Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite"), expectedCatalogHash())
    }
    private val engine by lazy { CampaignBattle(catalog, DicePort { faces.removeFirst() }) }
    private val spell = CampaignSpell.valueOf("RAY_OF_FROST")
    private val order = "${spell.name}:resident:opening"
    private val oldMiss = PartyDecision("p1", order, listOf(ThrownFace(20, 1), ThrownFace(20, 2)))

    @AfterEach
    fun closeCatalog() = catalog.close()

    @Test
    fun anOldMissUsesOnlyItsRealDiceAndFirstNewDecisionKeepsThePrefix() {
        val (game, start) = encounter()
        val older = start.journal.copy(decisions = listOf(oldMiss))
        val original = game.copy(party = older)
        val json = CampaignDelta.encodeCurrent(original)
        assertFalse(json.contains("revisedDamageFrom"))
        val read = requireNotNull(CampaignDelta.decodeCurrent(json).party)
        val delta = CampaignDelta.encode(null, original)
        val history = trialJson.createObjectNode()
        CampaignDelta.apply(history, delta)
        val restored = CampaignDelta.decodeHistory(history)
        CampaignDelta.verifyHead(delta, restored)
        assertEquals(read, restored.party)
        val resumed = engine.group.resume(game, read)
        assertEquals(0, resumed.frame.damage)
        assertFalse(resumed.view(game).containsKey("potentCantrip"))
        assertEquals(false, resumed.frame.hit)
        assertEquals(BattleResolutionRules.CURRENT, resumed.frame.resolutionRules)
        val next = engine.group.act(game, resumed, "END_TURN")
        assertEquals(1, next.journal.revisedDamageFrom)
        assertEquals(oldMiss, next.journal.decisions.first())
        assertEquals(next.frame, engine.group.resume(game, reload(next.journal)).frame)
        assertEquals(json, CampaignDelta.encodeCurrent(original))
        assertTrue(faces.isEmpty())
    }

    @Test
    fun currentMissReplaysWithHalfDamageAndCannotBeDowngradedByTruncatingItsDice() {
        val (game, start) = encounter()
        faces.addAll(listOf(1, 2, 7))
        val after = engine.group.act(game, start, order)
        val read = reload(after.journal)
        assertEquals(0, read.revisedDamageFrom)
        assertEquals(oldMiss.rolls + ThrownFace(8, 7), read.decisions.single().rolls)
        assertEquals(3, after.frame.damage)
        assertEquals(true, after.view(game)["potentCantrip"])
        assertEquals(true, engine.group.resume(game, read).view(game)["potentCantrip"])
        assertFalse(engine.group.act(game, after, "END_TURN").view(game).containsKey("potentCantrip"))
        assertEquals(false, after.frame.hit)
        assertTrue(after.frame.state.spellRiders.isEmpty())
        assertEquals(after.frame, engine.group.resume(game, read).frame)
        assertThrows(IllegalArgumentException::class.java) { engine.group.resume(game, read.copy(decisions = listOf(oldMiss))) }
        assertThrows(IllegalArgumentException::class.java) { engine.group.resume(game, read.copy(revisedDamageFrom = null)) }
        assertThrows(IllegalArgumentException::class.java) { read.copy(revisedDamageFrom = 1) }
        assertThrows(IllegalArgumentException::class.java) { read.copy(revisedDamageFrom = -1) }
        assertTrue(faces.isEmpty())
    }

    private fun reload(journal: PartyJournal): PartyJournal =
        trialJson.readValue(trialJson.writeValueAsBytes(journal), PartyJournal::class.java)

    private fun encounter(): Pair<CampaignSessionV2, PartyResult> {
        select(ClassBasis.WIZARD, spell)
        val wizard = saved().copy(growth = CampaignGrowth(gains = mapOf("p1" to thirdMagicGain(ClassBasis.WIZARD))))
        val hero = ActorRuntimeState.fresh(wizard.sheet(engine.armorTable))
        val game = wizard.copy(actors = mapOf("p1" to hero))
        val challenge = PartyChallenge(listOf(PartyHero(hero, 30)), listOf(ResidentKey.OPENING))
        faces.addAll(listOf(19, 1))
        return game to engine.group.start(game, challenge)
    }
}
