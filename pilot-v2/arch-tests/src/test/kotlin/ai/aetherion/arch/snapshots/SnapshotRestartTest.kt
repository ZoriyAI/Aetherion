package ai.aetherion.arch

import ai.aetherion.ai.AiRecipePort
import ai.aetherion.ai.RecipeContext
import ai.aetherion.ai.RecipeResult
import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActiveMagicState
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.Charges
import ai.aetherion.domain.ConsumableComponent
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ItemUseId
import ai.aetherion.domain.LightEmitterComponent
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MagicStateComponent
import ai.aetherion.domain.Rounds
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.SpellSlots
import ai.aetherion.domain.StorageFailure
import ai.aetherion.observer.EntityKnowledge
import ai.aetherion.observer.EntityRef
import ai.aetherion.observer.IdentityKnowledge
import ai.aetherion.server.ItemGrant
import ai.aetherion.server.ItemSession
import ai.aetherion.server.Seat
import ai.aetherion.server.expectedCatalogHash
import ai.aetherion.skin.SkinLocale
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.CleanupMode
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Files
import java.nio.file.Path

class SnapshotRestartTest {
    @TempDir(cleanup = CleanupMode.NEVER)
    lateinit var directory: Path
    private val root = Path.of(System.getProperty("aetherion.root"))
    private val id = CampaignId("mutating-table")
    private val owner = ActorId("owner")

    @Test
    fun `runtime facts survive database reopen without replaying recipe or catalog admission`() {
        var expected: CampaignState? = null
        catalog { source ->
            SqliteCampaignStorageAdapter(directory.resolve("saves.sqlite"), directory.resolve("backups")).use { storage ->
                val session = ItemSession(source, storage)
                val table = session.create(id, grant())
                expected = mutate(table.campaignState())
                val checkpoint = session.checkpoint(id, requireNotNull(expected), table.stateVersion)
                assertEquals(2L, checkpoint.stateVersion)
                assertThrows(StorageFailure.Conflict::class.java) { session.checkpoint(id, requireNotNull(expected), 1L) }
                val payload = requireNotNull(storage.load(id)).payload
                assertFalse(payload.contains("recipe"))
                assertTrue(payload.contains("catalogFileSha256"))
            }
        }
        catalog { source ->
            SqliteCampaignStorageAdapter(directory.resolve("saves.sqlite"), directory.resolve("backups")).use { storage ->
                val noReplay = object : AiRecipePort {
                    override fun decode(json: String, context: RecipeContext): RecipeResult = error("Snapshot must not replay a recipe")
                }
                val table = ItemSession(source, storage, noReplay).resume(id)
                assertEquals(expected, table.campaignState())
                assertEquals(2L, table.stateVersion)
                assertTrue(table.legalActions(owner).isEmpty())
                table.present(owner, SkinLocale.RU) { assertEquals("Личный жезл", it.entities.single().displayName) }
                table.present(owner, SkinLocale.EN) { assertEquals("Личный жезл", it.entities.single().displayName) }
            }
        }
    }

    private fun mutate(state: CampaignState): CampaignState {
        val actor = ActorStateCodec.restore(
            owner,
            HitPoints(3),
            HitPoints(10),
            HitPoints(2),
            listOf(SpellId("bless")),
            listOf(SpellSlots(SpellCircle(1), SlotCount(1), SlotCount(2))),
        )
        val item = state.entities.single()
        val changed = item.withComponent(requireNotNull(item.get<LightEmitterComponent>()).copy(expiresAtRound = Rounds(17)))
            .withComponent(requireNotNull(item.get<EquippableComponent>()).copy(equippedBy = null))
            .withComponent(ConsumableComponent(ItemUseId("charges"), Charges(2)))
            .withComponent(MagicStateComponent(MagicNature.CONFIRMED_YES, ActiveMagicState.ACTIVE, true))
        return CampaignState(listOf(actor), listOf(changed))
    }

    private fun grant(): ItemGrant = ItemGrant(
        owner,
        EntityRef("00000000-0000-4000-8000-000000000001"),
        listOf(
            Seat(
                owner,
                HitPoints(10),
                CharacterLevel(1),
                emptySet(),
                EntityKnowledge(IdentityKnowledge.IDENTIFIED, personalAlias = "Личный жезл"),
            ),
        ),
        Files.readString(root.resolve("examples/baton.json")),
        true,
    )

    private fun catalog(action: (SqliteCatalogAdapter) -> Unit) {
        SqliteCatalogAdapter(root.resolve("data/catalog-v2.sqlite"), expectedCatalogHash()).use(action)
    }
}
