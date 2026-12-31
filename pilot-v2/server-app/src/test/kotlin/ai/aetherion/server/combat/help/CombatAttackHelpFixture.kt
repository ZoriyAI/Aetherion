package ai.aetherion.server

import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue

/** Reopens SQLite through [CampaignPartyFixture] and replays each saved Help declaration without live dice. */
internal open class CombatAttackHelpFixture : PartyTacticsFixture() {
    protected val enemy = "resident:opening"
    protected val help = "HELP_ATTACK:$enemy"

    /** Admits every selected seat before recording initiative, preserving the real phone curtain transitions. */
    protected fun beginHelpParty(count: Int = 2): Map<String, Any?> {
        assemble(count)
        invite()
        (2..count).forEach { seat ->
            reveal("p$seat")
            if (seat == count) faces.addAll((0 until count).map { 20 - it * 5 } + 1)
            join()
        }
        return reveal("p1")
    }

    protected fun battle(view: Map<String, Any?> = run()) = view.getValue("battle") as Map<*, *>

    protected fun legal(view: Map<String, Any?> = run()) = battle(view)["legal"] as List<*>

    protected fun order(key: String) = send(CampaignVerb.BATTLE, mapOf("order" to key))

    protected fun helps(view: Map<String, Any?> = run()) = battle(view)["attackHelp"]

    protected fun assertHelp(view: Map<String, Any?>) = assertEquals(listOf(mapOf("helper" to "p1", "target" to enemy)), helps(view))

    protected fun left(seat: String, pool: Pool) = saved().actors.getValue(seat).resources.single { it.pool == pool }.left

    /** Compares persisted chronicle recovery and the JSON-round-tripped combat journal without consuming live dice. */
    protected fun assertReplay(view: Map<String, Any?>) {
        assertEquals(view, run())
        saved()
        withParty { engine, game, current ->
            val log = trialJson.readValue(trialJson.writeValueAsBytes(current.journal), PartyJournal::class.java)
            val restored = engine.group.resume(game, log)
            assertEquals(current.frame, restored.frame)
            assertEquals(current.actors, restored.actors)
            assertEquals(current.view(game), restored.view(game))
        }
        assertTrue(faces.isEmpty())
    }

    /** Illegal commands must preserve the accepted save, view, revision and queued dice atomically. */
    protected fun rejectOrder(key: String) {
        val before = saved()
        val view = run()
        val queue = faces.toList()
        assertThrows(IllegalArgumentException::class.java) { order(key) }
        assertEquals(before, saved())
        assertEquals(view, run())
        assertEquals(queue, faces.toList())
    }
}
