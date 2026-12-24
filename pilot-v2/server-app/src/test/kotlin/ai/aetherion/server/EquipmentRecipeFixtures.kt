package ai.aetherion.server

import ai.aetherion.ai.NetworkntAiRecipeAdapter
import ai.aetherion.ai.RecipeContext
import ai.aetherion.ai.RecipeResult
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.WeaponComponent
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertInstanceOf

internal object EquipmentRecipeFixtures {
    private val mapper = ObjectMapper()
    private val context = RecipeContext(BlueprintId("generated:equipment"))
    fun weapon(catalog: SqliteCatalogAdapter, id: String): WeaponComponent =
        CatalogBlueprints(catalog).resolve(decoded(recipe(catalog, id))).components.filterIsInstance<WeaponComponent>().single()

    fun decoded(recipe: ObjectNode): RecipeResult.Accepted = assertInstanceOf(
        RecipeResult.Accepted::class.java,
        NetworkntAiRecipeAdapter().decode(recipe.toString(), context),
    )

    fun recipe(catalog: SqliteCatalogAdapter, id: String): ObjectNode {
        val facts = requireNotNull(catalog.findRecord(BlueprintId("weapon:$id"))?.facts?.equipment?.weapon)
        val weapon = mapper.createObjectNode().put("type", "WeaponComponent").put("weaponId", id)
            .put("damageType", facts.damageType.name).put("handsRequired", facts.handsRequired.value)
            .put("ranged", facts.ranged)
        facts.damage?.let { weapon.put("diceCount", it.count.value).put("diceSides", it.sides.value) }
        facts.fixedDamage?.let { weapon.put("fixedDamage", it) }
        if (facts.ranged) weapon.put("normalRangeFt", facts.normalRange!!.value).put("longRangeFt", facts.longRange!!.value)
        val recipe = mapper.createObjectNode().put("recipeVersion", "2.0").put("entityKind", "item").put("baseBlueprintId", "weapon:$id")
        recipe.putArray("components").add(weapon)
            .add(
                mapper.createObjectNode().put(
                    "type",
                    "EquippableComponent",
                ).put("slot", "MAIN_HAND").put("handsRequired", facts.handsRequired.value),
            )
        recipe.set<ObjectNode>(
            "skin",
            mapper.readTree("""{"nameRu":"Предмет","nameEn":"Item","descriptionRu":"Описание","descriptionEn":"Description"}"""),
        )
        return recipe
    }
}
