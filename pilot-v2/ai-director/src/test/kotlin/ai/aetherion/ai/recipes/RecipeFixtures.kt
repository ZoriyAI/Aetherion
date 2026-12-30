package ai.aetherion.ai

import ai.aetherion.domain.BlueprintId
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode

internal object RecipeFixtures {
    val mapper = ObjectMapper()
    val context = RecipeContext(BlueprintId("generated:baton"))

    fun recipe(): ObjectNode = requireNotNull(javaClass.getResourceAsStream("/protocol-examples.json")).use {
        mapper.readTree(it).required("valid_ai_runtime_recipe_scifi_baton").deepCopy<ObjectNode>()
    }

    fun weapon(recipe: ObjectNode): ObjectNode = recipe.required("components").get(0) as ObjectNode
    fun equipment(recipe: ObjectNode): ObjectNode = recipe.required("components").get(1) as ObjectNode
    fun light(recipe: ObjectNode): ObjectNode = recipe.required("components").get(2) as ObjectNode
    fun magic(recipe: ObjectNode): ObjectNode = recipe.required("components").get(3) as ObjectNode
    fun skin(recipe: ObjectNode): ObjectNode = recipe.required("skin") as ObjectNode
    fun component(json: String): JsonNode = mapper.readTree(json)
}
