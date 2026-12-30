package ai.aetherion.ai

import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.WeaponComponent
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class RecipeOffHandEquipmentTest {
    private val adapter = NetworkntAiRecipeAdapter()

    @Test
    fun `nonlight and versatile one handed off hand recipes pass JSON and mechanical guards`() {
        listOf(false, true).forEach { versatile ->
            val recipe = RecipeFixtures.recipe()
            RecipeFixtures.equipment(recipe).put("slot", "OFF_HAND")
            val weapon = RecipeFixtures.weapon(recipe).put("light", false)
            if (versatile) {
                weapon.putArray("properties").add("VERSATILE")
                weapon.putObject("versatileDamage").put("count", 1).put("sides", 8)
            }
            val accepted = assertInstanceOf(RecipeResult.Accepted::class.java, adapter.decode(recipe.toString(), RecipeFixtures.context))
            assertEquals(EquipSlot.OFF_HAND, accepted.blueprint.components.filterIsInstance<EquippableComponent>().single().slot)
            assertTrue(!accepted.blueprint.components.filterIsInstance<WeaponComponent>().single().light)
        }
    }

    @Test
    fun `two handed off hand and mismatched grip recipes remain rejected`() {
        listOf(1, 2).forEach { equipmentHands ->
            val recipe = RecipeFixtures.recipe()
            RecipeFixtures.equipment(recipe).put("slot", "OFF_HAND").put("handsRequired", equipmentHands)
            RecipeFixtures.weapon(recipe).put("handsRequired", 2).put("light", true)
            assertInstanceOf(RecipeResult.Rejected::class.java, adapter.decode(recipe.toString(), RecipeFixtures.context))
        }
    }
}
