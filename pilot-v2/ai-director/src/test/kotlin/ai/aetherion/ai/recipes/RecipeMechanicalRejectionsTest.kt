package ai.aetherion.ai

import ai.aetherion.rules.AiRecipeValidator.Rejection
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertInstanceOf
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.DynamicTest
import org.junit.jupiter.api.TestFactory

class RecipeMechanicalRejectionsTest {
    private val port: AiRecipePort = NetworkntAiRecipeAdapter()

    @TestFactory
    fun `schema valid recipes still obey mechanical and construction invariants`(): List<DynamicTest> =
        (stateCases() + compositionCases()).map { (name, expected, mutate) ->
            DynamicTest.dynamicTest(name) {
                val recipe = RecipeFixtures.recipe()
                mutate(recipe)
                val result = assertInstanceOf(RecipeResult.Rejected::class.java, port.decode(recipe.toString(), RecipeFixtures.context))
                assertTrue(result.errors.contains(RecipeRejection.RuleViolation(expected)), result.toString())
            }
        }

    private fun stateCases(): List<Triple<String, Rejection, (ObjectNode) -> Unit>> = listOf(
        Triple("99 dice", Rejection.WEAPON_DICE_OUT_OF_TIER_BOUNDS) {
            RecipeFixtures.weapon(it).put("diceCount", 99)
            Unit
        },
        Triple("runtime active magic", Rejection.ACTIVE_MAGIC_FORBIDDEN) {
            RecipeFixtures.magic(it).put("activeEffect", "ACTIVE")
            Unit
        },
        Triple("suppressed magic", Rejection.STATIC_TEMPLATE_DYNAMIC_STATE) {
            RecipeFixtures.magic(it).put("suppressed", true)
            Unit
        },
        Triple("equipped actor", Rejection.STATIC_TEMPLATE_DYNAMIC_STATE) {
            RecipeFixtures.equipment(it).put("equippedBy", "hero:one")
            Unit
        },
        Triple("temporary light", Rejection.STATIC_TEMPLATE_DYNAMIC_STATE) {
            RecipeFixtures.light(it).put("expiresAtRound", 600)
            Unit
        },
    )

    private fun compositionCases(): List<Triple<String, Rejection, (ObjectNode) -> Unit>> = listOf(
        Triple("hand mismatch", Rejection.INCONSISTENT_WEAPON_EQUIPMENT) {
            RecipeFixtures.equipment(it).put("handsRequired", 2)
            Unit
        },
        Triple("non hand slot", Rejection.INVALID_EQUIPMENT_SLOT) {
            RecipeFixtures.equipment(it).put("slot", "BODY")
            Unit
        },
        Triple("inverted weapon range", Rejection.INVALID_WEAPON_RANGE) {
            RecipeFixtures.weapon(it).put("normalRangeFt", 60).put("longRangeFt", 30)
            Unit
        },
        Triple("repeated component with different data", Rejection.DUPLICATE_COMPONENT) {
            val duplicate = RecipeFixtures.weapon(it).deepCopy().put("weaponId", "mace")
            it.withArray("components").add(duplicate)
            Unit
        },
        Triple("filled template container", Rejection.STATIC_TEMPLATE_DYNAMIC_STATE) {
            it.withArray("components").add(
                RecipeFixtures.component(
                    """{"type":"ContainerComponent","capacityLb":10,"containedEntityIds":["item:one"]}""",
                ),
            )
            Unit
        },
    )
}
