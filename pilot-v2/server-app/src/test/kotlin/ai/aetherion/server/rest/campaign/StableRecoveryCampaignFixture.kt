package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import java.nio.file.Path

/**
 * Extends [CampaignRuntimeFixture] to exercise recovery through [TurnDispatcher] and retained SQLite snapshots.
 * Only the initial one-HP injury is imported; a real resident strike and three death saves produce stabilization.
 */
internal open class StableRecoveryCampaignFixture : CampaignRuntimeFixture() {
    protected val imported = CampaignId("stable-recovery-duel")
    protected val thrown = mutableListOf<Int>()

    /** Reopens storage and catalog on every request, making any accidental live reroll observable. */
    protected fun recoveryRun(command: CampaignCommand? = null): Map<String, Any?> {
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        return SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            var result: Map<String, Any?>? = null
            useStore {
                val dice = DicePort { die ->
                    thrown.add(die.value)
                    faces.removeFirst()
                }
                val dispatcher = TurnDispatcher(it, pin, gm, catalog, dice)
                result = if (command == null) dispatcher.read(imported) else dispatcher.dispatch(imported, command)
            }
            requireNotNull(result)
        }
    }

    protected fun recoverySend(verb: CampaignVerb, input: Any = emptyMap<String, String>()) =
        recoveryRun(cmd(verb, input)).also { revision++ }

    protected fun storedRecovery(): CampaignSessionV2 {
        var state: CampaignSessionV2? = null
        useStore { state = CampaignDelta.decodeCurrent(requireNotNull(it.load(imported)).payload) }
        return requireNotNull(state)
    }

    /** Imports through the storage contract and campaign codec, without editing tables or fabricating a death track. */
    protected fun injuredDuel(): Map<String, Any?> {
        launch()
        reply = "DUEL"
        say("Вызываю Дину на кулачный поединок")
        useStore { store ->
            val source = requireNotNull(store.load(base))
            val game = CampaignDelta.decodeCurrent(source.payload)
            val injured = game.copy(actors = game.actors + (who to game.actor().copy(currentHp = 1)))
            val importedSave = CampaignSave(imported, 1, source.engineVersion, pin, revision, CampaignDelta.encodeCurrent(injured))
            store.transaction { it.save(importedSave, null) }
        }
        faces.addAll(listOf(1, 20))
        return recoverySend(CampaignVerb.CONFIRM, mapOf("speed" to 30))
    }

    /** Records the d4 on the final stabilizing save; later clock advancement must consume no randomness. */
    protected fun stabilizedDuel(hours: Int = 2): Map<String, Any?> {
        injuredDuel()
        action = "STRIKE"
        faces.add(20)
        val fallen = recoverySend(CampaignVerb.NPC_STEP)
        assertEquals(0, (fallen["runtime"] as Map<*, *>)["currentHp"])
        action = "END_TURN"
        recoverySend(CampaignVerb.NPC_STEP)
        var stable = fallen
        repeat(3) { index ->
            faces.add(10)
            if (index == 2) faces.add(hours)
            stable = recoverySend(CampaignVerb.BATTLE, mapOf("order" to "DEATH_SAVE"))
            if (index < 2) {
                recoverySend(CampaignVerb.BATTLE, mapOf("order" to "END_TURN"))
                recoverySend(CampaignVerb.NPC_STEP)
            }
        }
        assertTrue((stable["battle"] as Map<*, *>)["ended"] == true)
        assertEquals("HERO_STABLE", (stable["battle"] as Map<*, *>)["outcome"])
        assertEquals(0, storedRecovery().actor().currentHp)
        assertTrue(storedRecovery().actor().death.stable)
        assertTrue(faces.isEmpty())
        return stable
    }

    /** Chronicle reconstruction checks persisted effects independently of the current snapshot's public projection. */
    protected fun assertRecoveryHistory() {
        val current = storedRecovery()
        useStore { assertEquals(current, CampaignChronicle.restore(it.history(imported, -1, current.base.revision))) }
    }

    /** Public recovery data is a small receipt; private scheduling data must not be serialized anywhere. */
    protected fun assertNoRecoveryInternals(view: Map<String, Any?>) {
        val tree = trialJson.valueToTree<com.fasterxml.jackson.databind.JsonNode>(view)
        listOf("recovery", "deadlines", "stableRecovery", "recoveryDueMinute", "recoveryHours", "recoveryRoll", "journal", "actors")
            .forEach { assertFalse(tree.findValues(it).isNotEmpty(), "Private field exposed: $it") }
    }
}
