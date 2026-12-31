package ai.aetherion.server

import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignSave
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue

/** Owns retained three-seat fixture setup, real damage admission and persistence checks shared by stabilization tests. */
internal open class CombatStabilizationFixture : CombatAttackHelpFixture() {
    protected val target = "p2"
    protected val stabilize = "HELP_STABILIZE:$target"
    protected val imported = CampaignId("stabilization-party")

    /** A low initial HP is fixture input. The real resident attack, rather than a fixture flag, causes dying. */
    protected fun importDyingParty(fallenEnemy: Boolean = false) {
        assembleParty()
        withParty { engine, original, initial ->
            val party = initial.journal.challenge
            val challenge = party.copy(
                heroes = party.heroes.map {
                    if (it.initial.hero == target) it.copy(initial = it.initial.copy(currentHp = 1)) else it
                },
            )
            var ready = engine.group.resume(original, initial.journal.copy(challenge = challenge))
            repeat(3) { ready = engine.group.act(original, ready, "END_TURN") }
            faces.add(20)
            ready = engine.group.act(original, ready, "STRIKE:$target")
            assertEquals(0, ready.actors.getValue(target).currentHp)
            assertFalse(ready.actors.getValue(target).death.dead)
            ready = engine.group.act(original, ready, "END_TURN")
            assertEquals("p1", ready.frame.next.raw)
            if (fallenEnemy) ready = defeatEnemy(engine, original, ready)
            val game = original.withParty(ready)
            assertEquals(null, ready.outcome)
            assertTrue(stabilize in ready.legal)
            val save = CampaignSave(imported, 1, "campaign-v5", pin, revision, CampaignDelta.encodeCurrent(game))
            useStore { store -> store.transaction { it.save(save, null) } }
        }
    }

    protected fun stored(): CampaignSessionV2 {
        var current: CampaignSessionV2? = null
        useStore { current = CampaignDelta.decodeCurrent(requireNotNull(it.load(imported)).payload) }
        return requireNotNull(current)
    }

    private fun assembleParty() {
        assemble(3, strength = 18)
        invite()
        reveal("p2")
        join()
        reveal("p3")
        faces.addAll(listOf(20, 15, 10, 1))
        join()
        reveal("p1")
    }

    /** Defeats the last foe through a real attack while the dying hero's successful save keeps the encounter open. */
    private fun defeatEnemy(engine: CampaignBattle, game: CampaignSessionV2, initial: PartyResult): PartyResult {
        faces.add(20)
        var ready = engine.group.act(game, initial, "STRIKE:$enemy")
        assertEquals(0, ready.residents.values.single().hp)
        ready = engine.group.act(game, ready, "END_TURN")
        faces.add(10)
        ready = engine.group.act(game, ready, "DEATH_SAVE")
        repeat(2) { ready = engine.group.act(game, ready, "END_TURN") }
        assertEquals("p1", ready.frame.next.raw)
        return ready
    }

    protected fun assertOnlyActionSpent(before: CampaignSessionV2, after: CampaignSessionV2) {
        assertEquals(0, after.actors.getValue("p1").resources.single { it.pool == Pool.ACTION }.left)
        assertEquals(1, after.actors.getValue("p1").resources.single { it.pool == Pool.BONUS_ACTION }.left)
        assertEquals(1, after.actors.getValue("p1").resources.single { it.pool == Pool.REACTION }.left)
        assertEquals(
            before.actors.getValue("p1").resources.filterNot { it.pool == Pool.ACTION },
            after.actors.getValue("p1").resources.filterNot { it.pool == Pool.ACTION },
        )
        assertEquals(before.actors.getValue("p3"), after.actors.getValue("p3"))
    }

    /** JSON replay and SQLite chronicle independently preserve the exact accepted die and action receipt. */
    protected fun verifyJournal(game: CampaignSessionV2) {
        withParty { engine, _, _ ->
            val journal = requireNotNull(game.party)
            val log = trialJson.readValue(trialJson.writeValueAsBytes(journal), PartyJournal::class.java)
            assertEquals(engine.group.resume(game, journal), engine.group.resume(game, log))
        }
        useStore { store ->
            val events = store.history(imported, -1, game.base.revision)
            assertEquals(listOf("IMPORT", "BATTLE"), events.map { it.verb })
            assertEquals(game, CampaignChronicle.restore(events))
        }
    }
}
