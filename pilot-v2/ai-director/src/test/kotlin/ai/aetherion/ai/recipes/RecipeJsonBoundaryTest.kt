package ai.aetherion.ai

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestFactory

class RecipeJsonBoundaryTest {
    private val port: AiRecipePort = NetworkntAiRecipeAdapter()

    @TestFactory
    fun `strict JSON parser rejects duplicate keys and invalid JSON`(): List<DynamicTest> = listOf(
        "empty input" to "",
        "whitespace input" to " \n\t ",
        "truncated object" to "{",
        "duplicate root key" to """{"recipeVersion":"2.0","recipeVersion":"2.0"}""",
        "nested duplicate key" to RecipeFixtures.recipe().toString().replace("\"diceCount\":1", "\"diceCount\":1,\"diceCount\":99"),
        "duplicate material key" to """{"parts":{"shaft":"wood","shaft":"iron"}}""",
        "escaped duplicate key" to """{"recipeVersion":"2.0","recipe\u0056ersion":"2.0"}""",
        "trailing value" to (RecipeFixtures.recipe().toString() + " {}"),
        "trailing garbage" to (RecipeFixtures.recipe().toString() + " garbage"),
        "comments" to """{/*comment*/"recipeVersion":"2.0"}""",
        "NaN" to """{"x":NaN}""",
        "single quotes" to "{'recipeVersion':'2.0'}",
    ).map { (name, input) ->
        DynamicTest.dynamicTest(name) {
            val result = assertInstanceOf(RecipeResult.Rejected::class.java, port.decode(input, RecipeFixtures.context))
            assertTrue(result.errors.any { it is RecipeRejection.MalformedJson }, result.toString())
        }
    }

    @TestFactory
    fun `non object JSON roots are schema rejections`(): List<DynamicTest> = listOf("null", "[]", "1", "\"text\"").map { json ->
        DynamicTest.dynamicTest(json) {
            val result = assertInstanceOf(RecipeResult.Rejected::class.java, port.decode(json, RecipeFixtures.context))
            assertTrue(result.errors.any { it is RecipeRejection.SchemaMismatch })
        }
    }

    @Test
    fun `UTF8 byte size is bounded before parsing`() {
        val smallPort = NetworkntAiRecipeAdapter(RecipeJsonLimits(maxBytes = 2))
        val result = assertInstanceOf(RecipeResult.Rejected::class.java, smallPort.decode("яа", RecipeFixtures.context))
        assertEquals(listOf(RecipeRejection.SizeLimitExceeded), result.errors)
    }

    @Test
    fun `deep nesting is bounded by Jackson`() {
        val input = "[".repeat(17) + "0" + "]".repeat(17)
        val result = assertInstanceOf(RecipeResult.Rejected::class.java, port.decode(input, RecipeFixtures.context))
        assertTrue(result.errors.any { it is RecipeRejection.MalformedJson })
    }

    @Test
    fun `string and numeric token limits are enforced`() {
        val inputs = listOf("\"" + "a".repeat(1025) + "\"", "1".repeat(33))
        inputs.forEach {
            val result = assertInstanceOf(RecipeResult.Rejected::class.java, port.decode(it, RecipeFixtures.context))
            assertTrue(result.errors.any { error -> error is RecipeRejection.MalformedJson }, result.toString())
        }
    }
}
