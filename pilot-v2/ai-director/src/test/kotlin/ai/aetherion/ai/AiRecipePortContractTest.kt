package ai.aetherion.ai

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.MaterialId
import ai.aetherion.domain.MaterialPartsComponent
import ai.aetherion.domain.PartId
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** The same boundary contract is reusable for a replacement JSON/schema adapter. */
abstract class AiRecipePortContractTest {
    protected abstract fun port(): AiRecipePort

    @Test
    fun `complete kit SciFi recipe reaches typed blueprint and separate presentation`() {
        val recipe = RecipeFixtures.recipe()
        val accepted = assertInstanceOf(RecipeResult.Accepted::class.java, port().decode(recipe.toString(), RecipeFixtures.context))
        assertEquals(BlueprintId("generated:baton"), accepted.blueprint.id)
        assertEquals(BlueprintId("weapon:club"), accepted.baseBlueprintId)
        val weapon = accepted.blueprint.components.filterIsInstance<WeaponComponent>().single()
        assertEquals(WeaponId("club"), weapon.weaponId)
        assertEquals(DiceCount(1), weapon.diceCount)
        assertEquals(DieSides(4), weapon.diceSides)
        assertEquals(DamageType.BLUDGEONING, weapon.damageType)
        assertEquals("Plasma Torch-Baton", accepted.skin.nameEn)
        assertEquals("props/scifi_torch_baton.glb", accepted.skin.modelGlb)
    }

    @Test
    fun `fantasy presentation changes no mechanic`() {
        val scifi = RecipeFixtures.recipe()
        val fantasy = RecipeFixtures.recipe()
        RecipeFixtures.skin(fantasy).put("nameRu", "Светящийся посох").put("nameEn", "Glowing Staff")
            .put("descriptionRu", "Посох с кристаллом.").put("descriptionEn", "A staff with a crystal.")
            .put("worldStyle", "high-fantasy").put("modelGlb", "props/crystal_staff.glb")
        val first = assertInstanceOf(RecipeResult.Accepted::class.java, port().decode(scifi.toString(), RecipeFixtures.context))
        val second = assertInstanceOf(RecipeResult.Accepted::class.java, port().decode(fantasy.toString(), RecipeFixtures.context))
        assertEquals(first.blueprint.id, second.blueprint.id)
        assertEquals(first.blueprint.components, second.blueprint.components)
        assertNotEquals(first.skin, second.skin)
    }

    @Test
    fun `valid recipe can compose every approved component`() {
        val recipe = RecipeFixtures.recipe()
        val components = recipe.withArray("components")
        components.add(RecipeFixtures.component("""{"type":"MaterialPartsComponent","parts":{"shaft":"wood","cap":"iron"}}"""))
        components.add(RecipeFixtures.component("""{"type":"ContainerComponent","capacityLb":5.5}"""))
        components.add(RecipeFixtures.component("""{"type":"KeyComponent","unlocksEntityId":"door:one#1"}"""))
        components.add(RecipeFixtures.component("""{"type":"ConsumableComponent","useId":"potion:healing","charges":1}"""))
        val result = assertInstanceOf(RecipeResult.Accepted::class.java, port().decode(recipe.toString(), RecipeFixtures.context))
        assertEquals(8, result.blueprint.components.size)
        val parts = result.blueprint.components.filterIsInstance<MaterialPartsComponent>().single().parts
        assertEquals(MaterialId("wood"), parts[PartId("shaft")])
    }

    @Test
    fun `tier boundary is enforced without altering accepted dice`() {
        val recipe = RecipeFixtures.recipe()
        RecipeFixtures.weapon(recipe).put("diceCount", 2)
        assertInstanceOf(RecipeResult.Accepted::class.java, port().decode(recipe.toString(), RecipeFixtures.context))
        val rejected = assertInstanceOf(
            RecipeResult.Rejected::class.java,
            port().decode(
                recipe.toString(),
                RecipeFixtures.context.copy(maxTierDice = DiceCount(1)),
            ),
        )
        assertTrue(rejected.errors.any { it is RecipeRejection.RuleViolation })
    }
}

class NetworkntAiRecipePortContractTest : AiRecipePortContractTest() {
    override fun port(): AiRecipePort = NetworkntAiRecipeAdapter()
}
