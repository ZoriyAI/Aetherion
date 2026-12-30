package ai.aetherion.ai

import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponProperty
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class RecipeEquipmentProjectionTest {
    private val adapter = NetworkntAiRecipeAdapter()

    @Test
    fun `fixed damage uses absent dice fields and is decoded without synthetic die`() {
        val recipe = RecipeFixtures.recipe()
        val node = RecipeFixtures.weapon(recipe)
        node.remove(listOf("diceCount", "diceSides"))
        node.put("fixedDamage", 1)
        node.putArray("properties").add("AMMUNITION").add("LOADING")
        val result = assertInstanceOf(RecipeResult.Accepted::class.java, adapter.decode(recipe.toString(), RecipeFixtures.context))
        val actual = result.blueprint.components.filterIsInstance<WeaponComponent>().single()
        assertEquals(1, actual.fixedDamage)
        assertNull(actual.damage)
        assertEquals(setOf(WeaponProperty.AMMUNITION, WeaponProperty.LOADING), actual.properties)
        node.put("diceCount", 1).put("diceSides", 1)
        assertInstanceOf(RecipeResult.Rejected::class.java, adapter.decode(recipe.toString(), RecipeFixtures.context))
    }

    @Test
    fun `alternate damage and thrown ranges are typed while excess damage remains rejected`() {
        val recipe = RecipeFixtures.recipe()
        val node = RecipeFixtures.weapon(recipe)
        node.put("thrownRangeFt", 20).put("longThrownRangeFt", 60)
        node.putObject("versatileDamage").put("count", 1).put("sides", 8)
        val result = assertInstanceOf(RecipeResult.Accepted::class.java, adapter.decode(recipe.toString(), RecipeFixtures.context))
        val weapon = result.blueprint.components.filterIsInstance<WeaponComponent>().single()
        assertEquals(5, weapon.normalRangeFt.value)
        assertEquals(20, weapon.thrownRangeFt?.value)
        assertEquals(60, weapon.longThrownRangeFt?.value)
        assertEquals(8, weapon.versatileDamage?.sides?.value)
        node.putObject("versatileDamage").put("count", 99).put("sides", 12)
        assertInstanceOf(RecipeResult.Rejected::class.java, adapter.decode(recipe.toString(), RecipeFixtures.context))
    }
}
