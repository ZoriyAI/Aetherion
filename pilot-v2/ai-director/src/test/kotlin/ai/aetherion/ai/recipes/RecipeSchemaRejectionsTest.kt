package ai.aetherion.ai

import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.TestFactory

class RecipeSchemaRejectionsTest {
    private val port: AiRecipePort = NetworkntAiRecipeAdapter()

    @TestFactory
    fun `closed shapes reject malformed component payloads`(): List<DynamicTest> = schemaCases().map { (name, mutate) ->
        DynamicTest.dynamicTest(name) {
            val recipe = RecipeFixtures.recipe()
            mutate(recipe)
            val result = assertInstanceOf(RecipeResult.Rejected::class.java, port.decode(recipe.toString(), RecipeFixtures.context))
            assertTrue(result.errors.any { it is RecipeRejection.SchemaMismatch }, result.toString())
        }
    }

    private fun schemaCases(): List<Pair<String, (ObjectNode) -> Unit>> = buildList {
        addAll(RecipeEnvelopeCases.all())
        addAll(RecipeWeaponCases.all())
        addAll(RecipeComponentCases.all())
        addAll(RecipeCompositionCases.all())
    }
}
