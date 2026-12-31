package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

/** Imports a legal pre-route solo save with a received die, then uses the real dispatcher and SQLite. */
internal class CampaignLegacyBardicDuelSqliteTest : CampaignPartyFixture() {
    private val legacyId = CampaignId("legacy-bardic-solo")
    private val thrown = mutableListOf<Int>()

    @Test
    fun savedInspiredSoloMissKeepsItsJournalAndDieAcrossContinuationRetryAndSqliteRestore() {
        val legacy = oldInspiredMiss()
        val original = CampaignSave(legacyId, 1, "campaign-v5", pin, revision, CampaignDelta.encodeCurrent(legacy))
        useStore { store -> store.transaction { it.save(original, null) } }

        val before = dispatchLegacy()
        assertEquals(false, battle(before)["hit"])
        assertFalse(battle(before).containsKey("members"))
        assertFalse(before.containsKey("bardicOffer"))
        assertEquals(listOf(20, 20, 20), thrown)
        useStore { store ->
            assertEquals(original, store.load(legacyId))
            assertTrue(store.history(legacyId, -1L, revision).isEmpty())
        }

        val command = cmd(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
        val continued = dispatchLegacy(command)
        revision++
        assertEquals("npc", battle(continued)["next"])
        assertFalse(battle(continued).containsKey("members"))
        assertFalse(continued.containsKey("bardicOffer"))
        assertEquals(continued, dispatchLegacy(command))
        assertEquals(continued, dispatchLegacy())
        verifyStored(legacy, command)
        assertEquals(listOf(20, 20, 20), thrown)
        assertTrue(faces.isEmpty())
    }

    private fun verifyStored(legacy: CampaignSessionV2, command: CampaignCommand) {
        useStore { store ->
            val save = requireNotNull(store.load(legacyId))
            val after = CampaignDelta.decodeCurrent(save.payload)
            val journal = requireNotNull(after.battle)
            assertNull(after.party)
            assertEquals(legacy.bardicDice.getValue("p2"), after.bardicDice["p2"])
            assertEquals(legacy.actors, after.actors)
            assertEquals(legacy.battle?.initiative, journal.initiative)
            assertEquals(legacy.battle?.initial, journal.initial)
            assertEquals(legacy.battle?.decisions, journal.decisions.dropLast(1))
            assertEquals(BattleDecision(BattleOrder.END_TURN, emptyList()), journal.decisions.last())
            assertEquals(1, journal.firstHitFrom)
            assertEquals(legacy.base.receipts + command.operation, after.base.receipts)
            assertEquals(revision, save.stateVersion)
            val events = store.history(legacyId, -1L, revision)
            assertEquals(listOf("IMPORT", "BATTLE"), events.map { it.verb })
            assertEquals(legacy, CampaignChronicle.restore(events.take(1)))
            assertEquals(after, CampaignChronicle.restore(events))
            CampaignChronicle.verifySnapshot(store, legacyId, after)
        }
    }

    private fun pendingInspiredDuel(): CampaignSessionV2 {
        assemble(cast = true)
        send(CampaignVerb.BARDIC_INSPIRATION, mapOf("target" to "p2", "perceivableAndWithin60Feet" to true))
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        say("Вызываю Дину на поединок")
        val pending = saved()
        assertFalse("p2" in pending.training || "p2" in pending.spells)
        assertEquals(StoredBardicDie("p1", 6, pending.minute * 60 + 3600), pending.bardicDice["p2"])
        assertEquals(DuelRulesRoute.SHARED_FIELD, DuelRulesRoute.select(pending))
        return pending
    }

    /** Replays the former solo confirmation path in test data; the production route selector stays intact. */
    private fun oldInspiredMiss(): CampaignSessionV2 {
        val pending = pendingInspiredDuel()
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        return SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val engine = CampaignBattle(catalog, recordingDice())
            faces.addAll(listOf(20, 1, 6))
            val confirm = cmd(CampaignVerb.CONFIRM, mapOf("speed" to 30))
            val key = requireNotNull(pending.residents.pending)
            val start = engine.start(pending.sheet(engine.armorTable), pending.actor(), 30, opponent = key)
            val narration = pending.record(requireNotNull(pending.base.pending), "Началась схватка.", "Старый поединок.")
            val started = recorded(pending.withEncounter(narration, start), confirm)
            revision++
            val strike = cmd(CampaignVerb.BATTLE, mapOf("order" to "STRIKE"))
            val miss = engine.act(started.sheet(engine.armorTable), requireNotNull(started.battle), BattleOrder.STRIKE)
            val oldJournal = miss.journal.copy(firstHitFrom = null)
            val oldMiss = engine.resume(started.sheet(engine.armorTable), oldJournal)
            val legacy = recorded(started.withEncounter(started.base.copy(answer = null), oldMiss), strike)
            revision++
            legacy.validate(engine)
            assertEquals(false, requireNotNull(legacy.encounter(engine)).view["hit"])
            assertNull(oldMiss.frame.pendingBardic)
            assertNull(legacy.party)
            assertNull(requireNotNull(legacy.battle).firstHitFrom)
            assertEquals(listOf(ThrownFace(20, 6)), oldJournal.decisions.single().rolls)
            assertEquals(pending.bardicDice, legacy.bardicDice)
            assertEquals(DuelRulesRoute.SHARED_FIELD, DuelRulesRoute.select(legacy))
            legacy
        }
    }

    private fun recorded(state: CampaignSessionV2, command: CampaignCommand): CampaignSessionV2 = state.copy(
        base = state.base.copy(receipts = state.base.receipts + command.operation, lastDigest = command.digest()),
    )

    /** Every read, initial continuation and retry constructs fresh SQLite and dispatcher instances. */
    private fun dispatchLegacy(command: CampaignCommand? = null): Map<String, Any?> {
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        return SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            var view: Map<String, Any?>? = null
            useStore { store ->
                val dispatcher = TurnDispatcher(store, pin, gm, catalog, recordingDice())
                view = if (command == null) dispatcher.read(legacyId) else dispatcher.dispatch(legacyId, command)
            }
            requireNotNull(view)
        }
    }

    private fun recordingDice() = DicePort { die ->
        thrown.add(die.value)
        faces.removeFirst()
    }

    private fun battle(view: Map<String, Any?>) = view["battle"] as Map<*, *>
}
