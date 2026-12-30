package ai.aetherion.server

import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.ValueSource

/** Reopens an actual pre-feature SQLite snapshot, imports its history and commits one post-upgrade attack. */
internal class CampaignFrenzySqliteTest : CampaignFrenzyFixture() {
    @ParameterizedTest
    @ValueSource(booleans = [false, true])
    fun oldDeclarationSurvivesReadAndFirstNewCommandWithExactlyOneBoundaryAndReceipt(party: Boolean) {
        prepareFrenzy(party)
        advanceFrenzyToFifth()
        strikeBattle(party)
        val legacy = frenzyEngine { engine, game -> legacy(game, engine, party) }
        val id = CampaignId("frenzy-legacy")
        val original = CampaignSave(id, 1, "campaign-v5", pin, revision, CampaignDelta.encodeCurrent(legacy))
        assertFalse(original.payload.contains("firstHitFrom"))
        useStore { store -> store.transaction { it.save(original, null) } }
        val before = run(id = id)
        assertFalse(battle(before).containsKey("frenzyDice"))
        useStore { assertEquals(original, it.load(id)) }
        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to frenzyKey(party, "STRIKE")))
        faces.addAll(listOf(1, 12))
        val after = run(command, id)
        assertEquals(4, battle(after)["damage"])
        assertFalse(battle(after).containsKey("frenzyDice"))
        assertEquals(after, run(command, id))
        assertEquals(after, run(id = id))
        verifyStored(id, party, legacy)
        assertTrue(faces.isEmpty())
    }

    /** Uses only real old faces and a sheet-earned subclass; no computed first-hit flag is supplied. */
    private fun legacy(game: CampaignSessionV2, engine: CampaignBattle, party: Boolean): CampaignSessionV2 {
        val rolls = listOf(ThrownFace(20, 1), ThrownFace(20, 2))
        if (party) {
            val log = requireNotNull(game.party).copy(
                decisions = listOf(
                    PartyDecision("p1", "RAGE", emptyList()),
                    PartyDecision("p1", "RECKLESS_STRIKE:resident:opening", rolls),
                ),
                revisedDamageFrom = 0,
            )
            val before = engine.group.resume(game, log)
            return game.copy(party = log, actors = before.actors)
        }
        val log = requireNotNull(game.battle).copy(
            decisions = listOf(BattleDecision(BattleOrder.RAGE, emptyList()), BattleDecision(BattleOrder.RECKLESS_STRIKE, rolls)),
        )
        val before = engine.resume(game.sheet(engine.armorTable), log)
        return game.copy(battle = log, actors = game.actors + ("p1" to before.actor))
    }

    private fun verifyStored(id: CampaignId, party: Boolean, legacy: CampaignSessionV2) {
        useStore { store ->
            val save = requireNotNull(store.load(id))
            val current = CampaignDelta.decodeCurrent(save.payload)
            val journal = trialJson.readTree(save.payload).path(if (party) "party" else "battle")
            assertEquals(2, journal.required("firstHitFrom").intValue())
            if (party) {
                assertEquals(0, current.party?.revisedDamageFrom)
                assertEquals(legacy.party?.decisions, current.party?.decisions?.take(2))
            } else {
                assertEquals(legacy.battle?.decisions, current.battle?.decisions?.take(2))
            }
            val events = store.history(id, -1, current.base.revision)
            assertEquals(listOf("IMPORT", "BATTLE"), events.map { it.verb })
            assertEquals(current, CampaignChronicle.restore(events))
            CampaignChronicle.verifySnapshot(store, id, current)
            assertEquals(legacy.base.receipts + revision.toString().padStart(32, '0'), current.base.receipts)
        }
    }
}
