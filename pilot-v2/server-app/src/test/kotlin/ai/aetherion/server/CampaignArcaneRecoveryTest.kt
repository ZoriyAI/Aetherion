package ai.aetherion.server

import ai.aetherion.ai.StoryPort
import ai.aetherion.ai.StoryRole
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class CampaignArcaneRecoveryTest : CampaignPartyFixture() {
    override val gm = StoryPort { role, context ->
        if (role == StoryRole.ACTIVITY) trialJson.writeValueAsString(ActivityOffer(reply, "")) else super.gm.propose(role, context)
    }

    private fun shortRest(): CampaignSessionV2 {
        val hero = group.heroes.first().copy(basis = ClassBasis.WIZARD)
        send(CampaignVerb.CREATE, Company("p1", group.premise, listOf(hero)))
        send(CampaignVerb.ACCEPT)
        send(CampaignVerb.SHEET, characterInput(ClassBasis.WIZARD).copy(armor = null, shield = false))
        say("Отдыхаю один час.")
        send(CampaignVerb.CONFIRM)
        val state = saved()
        // Seed an expended slot to exercise the rest boundary independently of spell selection.
        val actor = state.actor().let { it.copy(slots = it.slots.map { slot -> slot.copy(used = 1) }) }
        return state.copy(actors = state.actors + (state.base.active to actor))
    }

    private fun <T> withEngine(block: (CampaignBattle) -> T): T {
        val path = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        return SqliteCatalogAdapter(path, expectedCatalogHash()).use { catalog ->
            block(CampaignBattle(catalog, DicePort { error("Recovery must not roll dice") }))
        }
    }

    @Test
    fun selectedRecoveryClosesRestAndSurvivesDeltaReplay() = withEngine { engine ->
        val before = shortRest()
        assertEquals(
            mapOf("arcane" to mapOf("budget" to 1, "slots" to listOf(mapOf("circle" to 1, "used" to 1)))),
            arcaneRestView(before.sheet(engine.armorTable), before.actor()),
        )
        val after = before.finishArcaneRest(cmd(CampaignVerb.REST_FINISH, mapOf("recover" to mapOf("1" to 1))), engine)
        assertNull(after.rest)
        assertEquals(0, after.actor().slots.single().used)
        assertEquals(0, after.actor().resources.single { it.pool == Pool.ARCANE_RECOVERY }.left)
        val delta = CampaignDelta.encode(before, after)
        val tree = trialJson.createObjectNode()
        CampaignDelta.apply(tree, CampaignDelta.encode(null, before))
        CampaignDelta.apply(tree, delta)
        val restored = CampaignDelta.decodeHistory(tree)
        assertEquals(after, restored)
        CampaignDelta.verifyHead(delta, restored)
        restored.validate(engine)
        val long = CampaignRest.begin(restored.sheet(engine.armorTable), restored.actor(), restored.minute, RestKind.LONG).actor
        assertEquals(1, long.resources.single { it.pool == Pool.ARCANE_RECOVERY }.left)
        assertEquals(0, long.slots.single().used)
    }

    @Test
    fun declineAndInvalidChoicesDoNotSpendTheFeature() = withEngine { engine ->
        val before = shortRest()
        val decline = before.finishArcaneRest(cmd(CampaignVerb.REST_FINISH), engine)
        assertNull(decline.rest)
        assertEquals(before.actor(), decline.actor())
        for (choice in listOf(emptyMap(), mapOf("6" to 1), mapOf("1" to 2), mapOf("1" to 0), mapOf("1" to "1"))) {
            assertThrows(IllegalArgumentException::class.java) {
                before.finishArcaneRest(cmd(CampaignVerb.REST_FINISH, mapOf("recover" to choice)), engine)
            }
        }
        val spent = before.actor().copy(resources = before.actor().resources + RuntimePool(Pool.ARCANE_RECOVERY, 0, 1))
        assertFalse(arcaneRestView(before.sheet(engine.armorTable), spent).containsKey("arcane"))
        val again = before.copy(actors = before.actors + (before.base.active to spent))
        assertThrows(IllegalArgumentException::class.java) {
            again.finishArcaneRest(cmd(CampaignVerb.REST_FINISH, mapOf("recover" to mapOf("1" to 1))), engine)
        }
    }
}
