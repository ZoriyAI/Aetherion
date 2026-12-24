package ai.aetherion.arch

import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.StorageFailure
import ai.aetherion.domain.WeaponId
import ai.aetherion.observer.EntityKnowledge
import ai.aetherion.observer.EntityRef
import ai.aetherion.observer.IdentityKnowledge
import ai.aetherion.observer.MagicDetection
import ai.aetherion.server.ItemGrant
import ai.aetherion.server.ItemSession
import ai.aetherion.server.ItemTable
import ai.aetherion.server.Seat
import ai.aetherion.server.SessionRefused
import ai.aetherion.server.expectedCatalogHash
import ai.aetherion.skin.SkinLocale
import ai.aetherion.skin.SkinnedEntityView
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.CleanupMode
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path
import java.util.UUID

class ItemSessionTest {
    @TempDir(cleanup = CleanupMode.NEVER)
    lateinit var directory: Path
    private val root = Path.of(System.getProperty("aetherion.root"))
    private val id = CampaignId("table")
    private val owner = ActorId("owner")
    private val guest = ActorId("guest")
    private val baton = Files.readString(root.resolve("examples/baton.json"))

    @Test
    fun `same saved item keeps distinct views across real database reopen and locale changes`() {
        val grant = grant(baton)
        withSession { service, _ ->
            val table = service.create(id, grant)
            assertEquals("Плазменный фонарь-дубинка", table.seen(owner, SkinLocale.RU).displayName)
            assertEquals(WeaponId("club"), table.legalActions(owner).single().weaponId)
            assertTrue(table.legalActions(guest).isEmpty())
        }
        withSession(expectLookup = false) { service, _ ->
            val table = service.resume(id)
            val stranger = table.seen(guest)
            assertEquals(grant.publicRef, stranger.source.publicRef)
            assertEquals(20, stranger.source.visibleLightBrightFt?.value)
            assertEquals("Unidentified item", stranger.displayName)
            assertEquals("Its properties are unknown.", stranger.description)
            assertNull(stranger.modelGlb)
            assertEquals(MagicDetection.UNKNOWN, stranger.source.magicDetection)
            assertEquals("Plasma Torch-Baton", table.seen(owner).displayName)
            assertThrows(IllegalArgumentException::class.java) { table.seen(ActorId("outsider")) }
        }
        withSession { service, _ ->
            assertThrows(StorageFailure.Conflict::class.java) { service.create(id, grant) }
        }
    }

    @Test
    fun `a new setting changes appearance not the action or a personal alias`() {
        withSession { session, _ ->
            val first = session.create(id, grant(baton, "North"))
            val other = Files.readString(root.resolve("examples/lantern.json"))
            val next = session.create(CampaignId("other"), grant(other))
            val before = first.legalActions(owner).single()
            val after = next.legalActions(owner).single()
            assertEquals(first.campaignState().entities.single().id, before.sourceEntityId)
            assertEquals(next.campaignState().entities.single().id, after.sourceEntityId)
            assertNotEquals(before.sourceEntityId, after.sourceEntityId)
            assertEquals(before.copy(sourceEntityId = after.sourceEntityId), after)
            assertEquals(first.legalActions(owner), session.resume(id).legalActions(owner))
            assertEquals("North", session.resume(id).seen(owner).displayName)
            assertNull(first.seen(guest).source.personalAlias)
            assertEquals("Watchman’s Rod", next.seen(owner).displayName)
        }
    }

    @Test
    fun `ambiguous aliases unknown bases and altered weapon facts never save a campaign`() {
        val rejected = mapOf(
            baton.replace("weapon:club", "monster:goblin") to SessionRefused.Reason.AMBIGUOUS_BASE,
            baton.replace("weapon:club", "rule:light") to SessionRefused.Reason.UNKNOWN_BASE,
            baton.replace("BLUDGEONING", "FIRE") to SessionRefused.Reason.BASE_MISMATCH,
            baton.replace("\"diceSides\": 4", "\"diceSides\": 8") to SessionRefused.Reason.BASE_MISMATCH,
            baton.replace("\"diceCount\": 1", "\"diceCount\": 99") to SessionRefused.Reason.INVALID_RECIPE,
            baton.replace("INACTIVE", "ACTIVE") to SessionRefused.Reason.INVALID_RECIPE,
        )
        withSession { service, store ->
            rejected.forEach { (invalid, reason) ->
                val error = assertThrows(SessionRefused::class.java) { service.create(id, grant(invalid)) }
                assertEquals(reason, error.reason)
                assertNull(store.load(id))
            }
        }
    }

    private fun withSession(expectLookup: Boolean = true, check: (ItemSession, SqliteCampaignStorageAdapter) -> Unit) {
        SqliteCatalogAdapter(root.resolve("data/catalog-v2.sqlite"), expectedCatalogHash()).use { catalog ->
            SqliteCampaignStorageAdapter(directory.resolve("saves.sqlite"), directory.resolve("backups")).use { store ->
                check(ItemSession(catalog, store), store)
                val lookups = catalog.diagnostics().aliasResolutions
                assertEquals(expectLookup, lookups > 0, "Alias resolution must run only during admission")
            }
        }
    }

    private fun ItemTable.seen(actor: ActorId, locale: SkinLocale = SkinLocale.EN): SkinnedEntityView {
        val output = mutableListOf<SkinnedEntityView>()
        present(actor, locale) { output.addAll(it.entities) }
        return output.single()
    }

    private fun grant(json: String, alias: String? = null): ItemGrant {
        val knowledge = EntityKnowledge(IdentityKnowledge.IDENTIFIED, personalAlias = alias)
        val party = listOf(
            Seat(owner, HitPoints(10), CharacterLevel(1), emptySet(), knowledge),
            Seat(guest, HitPoints(10), CharacterLevel(1), emptySet(), EntityKnowledge()),
        )
        return ItemGrant(owner, EntityRef(UUID.randomUUID().toString()), party, json, true)
    }
}
