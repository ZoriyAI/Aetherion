package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActiveMagicState
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.AttackUse
import ai.aetherion.domain.CampaignState
import ai.aetherion.domain.CommandResult
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.GripMode
import ai.aetherion.domain.Hands
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MagicStateComponent
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WorldEntity
import ai.aetherion.rules.TableEngine
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

class GripAndKnowledgeTest {
    private val engine = TableEngine()
    private val actor = ActorId("one")
    private val actors = listOf(ActorStateCodec.restore(actor, HitPoints(8), HitPoints(8)))
    private val main = EntityId("instance:1")
    private val db = Path.of(System.getProperty("aetherion.root"), "data/catalog-v2.sqlite")

    private fun wield(weapon: WeaponComponent): WorldEntity =
        WorldEntity(main, components = listOf(weapon, EquippableComponent(EquipSlot.MAIN_HAND, weapon.handsRequired, actor)))

    @Test
    fun `all seven versatile weapons use alternate dice only for two handed melee`() {
        SqliteCatalogAdapter(db, expectedCatalogHash()).use { catalog ->
            for (id in listOf("battleaxe", "longsword", "warhammer", "war-pick", "quarterstaff", "spear", "trident")) {
                val weapon = EquipmentRecipeFixtures.weapon(catalog, id)
                verifyModes(weapon, id)
            }
        }
    }

    private fun verifyModes(weapon: WeaponComponent, id: String) {
        val before = CampaignState(actors, listOf(wield(weapon)))
        val changed = engine.changeGrip(before, actor, main, GripMode.TWO_HANDED)
        val after = assertInstanceOf(CommandResult.Accepted::class.java, changed).state
        assertEquals(weapon.damage, engine.strike(before, actor, main, AttackUse.MELEE)?.dice)
        assertEquals(weapon.versatileDamage, engine.strike(after, actor, main, AttackUse.MELEE)?.dice)
        val thrown = engine.strike(after, actor, main, AttackUse.THROWN)
        if (id in setOf("spear", "trident")) assertEquals(weapon.damage, thrown?.dice) else assertNull(thrown)
        assertEquals(before, engine.changeGrip(after, actor, main, GripMode.ONE_HANDED).state)
    }

    @Test
    fun `ownership a free second hand and a versatile weapon are all necessary`() {
        SqliteCatalogAdapter(db, expectedCatalogHash()).use { catalog ->
            val sword = wield(EquipmentRecipeFixtures.weapon(catalog, "longsword"))
            val shield = WorldEntity(EntityId("second"), components = listOf(EquippableComponent(EquipSlot.OFF_HAND, Hands(1), actor)))
            val occupied = CampaignState(actors, listOf(sword, shield))
            val club = CampaignState(actors, listOf(wield(EquipmentRecipeFixtures.weapon(catalog, "club"))))
            for (state in listOf(occupied, club)) {
                val result = engine.changeGrip(state, actor, main, GripMode.TWO_HANDED)
                assertSame(state, assertInstanceOf(CommandResult.Rejected::class.java, result).state)
            }
            val free = CampaignState(actors, listOf(sword))
            assertSame(free, engine.changeGrip(free, ActorId("other"), main, GripMode.TWO_HANDED).state)
        }
    }

    @Test
    fun `unknown does not imply a magic power or authorization to activate one`() {
        val policy = reviewedItemComponentPolicy()
        val unknown = MagicStateComponent(MagicNature.UNKNOWN, ActiveMagicState.INACTIVE)
        assertTrue(policy.allows(null, listOf(unknown)))
        assertFalse(policy.allows(null, listOf(unknown.copy(activeEffect = ActiveMagicState.ACTIVE))))
        assertFalse(policy.allows(null, listOf(unknown.copy(suppressed = true))))
        assertFalse(policy.allows(null, listOf(unknown.copy(nature = MagicNature.CONFIRMED_YES))))
    }
}
