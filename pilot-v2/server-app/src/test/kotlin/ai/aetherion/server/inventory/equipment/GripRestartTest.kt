package ai.aetherion.server

import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.AttackUse
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.GripMode
import ai.aetherion.domain.HitPoints
import ai.aetherion.observer.EntityKnowledge
import ai.aetherion.observer.EntityRef
import ai.aetherion.observer.IdentityKnowledge
import ai.aetherion.rules.TableEngine
import ai.aetherion.skin.SkinLocale
import com.fasterxml.jackson.databind.node.ArrayNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.CleanupMode
import org.junit.jupiter.api.io.TempDir
import java.nio.file.Path
import java.util.UUID

class GripRestartTest {
    private val db = Path.of(System.getProperty("aetherion.root"), "data/catalog-v2.sqlite")
    private val hero = ActorId("p1")
    private val guest = ActorId("p2")
    private val campaign = CampaignId("grip")
    private fun grant(catalog: SqliteCatalogAdapter): ItemGrant {
        val recipe = EquipmentRecipeFixtures.recipe(catalog, "longsword")
        (recipe.required("components") as ArrayNode).addObject()
            .put("type", "MagicStateComponent").put("nature", "UNKNOWN").put("activeEffect", "INACTIVE")
        val seats = listOf(
            Seat(hero, HitPoints(10), CharacterLevel(1), emptySet(), EntityKnowledge(IdentityKnowledge.IDENTIFIED)),
            Seat(guest, HitPoints(10), CharacterLevel(1), emptySet(), EntityKnowledge()),
        )
        return ItemGrant(hero, EntityRef(UUID.randomUUID().toString()), seats, recipe.toString(), true)
    }

    @Test
    fun gripAndPrivacySurviveRealDatabaseRestart(@TempDir(cleanup = CleanupMode.NEVER) dir: Path) {
        val engine = TableEngine()
        val file = dir.resolve("save.sqlite")
        val backup = dir.resolve("backup")
        SqliteCatalogAdapter(db, expectedCatalogHash()).use { catalog ->
            SqliteCampaignStorageAdapter(file, backup).use { storage ->
                val session = ItemSession(catalog, storage)
                val table = session.create(campaign, grant(catalog))
                val state = table.campaignState()
                val next = engine.changeGrip(state, hero, state.entities.single().id, GripMode.TWO_HANDED).state
                session.checkpoint(campaign, next, table.stateVersion)
            }
        }
        SqliteCatalogAdapter(db, expectedCatalogHash()).use { catalog ->
            SqliteCampaignStorageAdapter(file, backup).use { storage ->
                val table = ItemSession(catalog, storage).resume(campaign)
                val state = table.campaignState()
                val strike = engine.strike(state, hero, state.entities.single().id, AttackUse.MELEE)
                assertEquals(10, strike?.dice?.sides?.value)
                table.present(
                    guest,
                    SkinLocale.EN,
                    ObserverOutputPort { view ->
                        assertEquals("Unidentified item", view.entities.single().displayName)
                    },
                )
            }
        }
    }
}
