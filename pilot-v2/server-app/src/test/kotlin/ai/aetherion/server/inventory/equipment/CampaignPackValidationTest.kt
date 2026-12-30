package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class CampaignPackValidationTest : CampaignPackFixture() {
    private fun <T> withEngine(action: (CampaignBattle) -> T): T {
        val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
        return SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            action(CampaignBattle(catalog, DicePort { throw AssertionError("Gear must not roll dice") }))
        }
    }

    @Test
    fun missingSheetCannotReceiveOrOperateGear() {
        armed(second = false)
        val dagger = saved().equipped.getValue("p1")
        rejects(gearInput("OFFER", dagger.instanceId, "to" to "p2"))
        send(CampaignVerb.PASS, mapOf("next" to "p2"))
        reveal("p2")
        rejects(gearInput("STOW", dagger.instanceId))
        assertNull(run()["pack"])
    }

    @Test
    fun duplicateUnownedForeignAndDanglingInventoryReferencesAreRejected() {
        armed()
        val state = saved()
        val item = state.equipped.getValue("p1")
        val malformed = listOf(
            state.copy(pack = CampaignPack(stowed = listOf(item))),
            state.copy(equipped = emptyMap(), pack = CampaignPack(stowed = listOf(item.copy(owner = "p3")))),
            state.copy(equipped = emptyMap(), pack = CampaignPack(stowed = listOf(item.copy(instanceId = "item:" + "f".repeat(32))))),
            state.copy(pack = CampaignPack(origins = mapOf(item.instanceId to "p3"))),
            state.copy(pack = CampaignPack(origins = mapOf("item:" + "f".repeat(32) to "p1"))),
            state.copy(pack = CampaignPack(offer = CampaignPackOffer("p1", "p2", item.instanceId))),
            state.copy(pack = CampaignPack(offer = CampaignPackOffer("p2", "p1", item.instanceId))),
        )
        withEngine { engine ->
            malformed.forEach { assertThrows(IllegalArgumentException::class.java) { it.validatePack(engine) } }
        }
        assertEquals(state, saved())
    }

    @Test
    fun unconsciousOwnersAndRecipientsCannotMakeEquipmentChoices() {
        armed()
        val state = saved()
        val item = state.equipped.getValue("p1")
        withEngine { engine ->
            listOf("p1", "p2").forEach { seat ->
                val actor = state.actors.getValue(seat)
                val fallen = actor.copy(
                    currentHp = 0,
                    unconsciousFromHp = true,
                    conditions =
                    actor.conditions + setOf(Condition.PRONE, Condition.UNCONSCIOUS),
                )
                val unconscious = state.copy(actors = state.actors + (seat to fallen))
                val choice = if (seat == "p1") gearInput("STOW", item.instanceId) else gearInput("OFFER", item.instanceId, "to" to "p2")
                assertThrows(IllegalArgumentException::class.java) { unconscious.handleGear(cmd(CampaignVerb.GEAR, choice), engine) }
            }
        }
        assertEquals(state, saved())
    }

    @Test
    fun handoffPendingLineRestAndCombatSuppressGearProjection() {
        armed()
        val state = saved()
        val item = state.equipped.getValue("p1")
        withEngine { engine ->
            assertNull(state.packView(engine, inEncounter = true))
            assertNull(state.copy(base = state.base.transferTo("p2")).packView(engine))
            val pending = state.copy(base = state.base.copy(pending = HeroLine("p1", MoveKind.FREE, null, "Проверяю дверь")))
            val resting = state.copy(rest = RestWindow(null, 0))
            listOf(pending, resting).forEach {
                assertNull(it.packView(engine))
                assertThrows(IllegalArgumentException::class.java) {
                    it.handleGear(cmd(CampaignVerb.GEAR, gearInput("STOW", item.instanceId)), engine)
                }
            }
        }
        assertEquals(state, saved())
    }
}
