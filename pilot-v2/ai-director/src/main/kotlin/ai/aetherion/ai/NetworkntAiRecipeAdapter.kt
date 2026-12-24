package ai.aetherion.ai

import ai.aetherion.domain.Blueprint
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.Feet
import ai.aetherion.rules.AiRecipeValidator
import com.fasterxml.jackson.core.JsonFactory
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.core.StreamReadConstraints
import com.fasterxml.jackson.core.StreamReadFeature
import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import com.networknt.schema.JsonSchemaFactory
import com.networknt.schema.SpecVersion

/** Jackson 2 parses JSON; networknt validates Draft 2020-12; pure rules own mechanical policy. */
class NetworkntAiRecipeAdapter(private val limits: RecipeJsonLimits = RecipeJsonLimits()) : AiRecipePort {
    private val mapper = ObjectMapper(
        JsonFactory.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .streamReadConstraints(
                StreamReadConstraints.builder().maxNestingDepth(limits.maxNestingDepth)
                    .maxStringLength(limits.maxStringLength).maxNumberLength(limits.maxNumberLength).build(),
            ).build(),
    ).enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
    private val schema = requireNotNull(javaClass.getResourceAsStream("/ai-entity-recipe-v2.schema.json")) {
        "Missing AI recipe schema resource"
    }.use { JsonSchemaFactory.getInstance(SpecVersion.VersionFlag.V202012).getSchema(it) }
    private val components = JacksonRecipeComponents()

    override fun decode(json: String, context: RecipeContext): RecipeResult {
        if (json.length > limits.maxBytes || json.toByteArray(Charsets.UTF_8).size > limits.maxBytes) {
            return RecipeResult.Rejected(listOf(RecipeRejection.SizeLimitExceeded))
        }
        return try {
            val tree = mapper.readTree(json)
            if (tree == null || tree.isMissingNode) malformedEmptyInput() else validate(tree, context)
        } catch (failure: JsonProcessingException) {
            RecipeResult.Rejected(listOf(RecipeRejection.MalformedJson(failure)))
        } catch (failure: IllegalArgumentException) {
            RecipeResult.Rejected(listOf(RecipeRejection.InvalidComponent(failure)))
        } catch (failure: RuntimeException) {
            RecipeResult.Rejected(listOf(RecipeRejection.AdapterFailure(failure)))
        }
    }

    private fun validate(tree: JsonNode, context: RecipeContext): RecipeResult {
        val violations = schema.validate(tree).map { SchemaViolation(it.instanceLocation.toString(), it.type) }
            .sortedWith(compareBy(SchemaViolation::instanceLocation, SchemaViolation::keyword))
        if (violations.isNotEmpty()) {
            return RecipeResult.Rejected(listOf(RecipeRejection.SchemaMismatch(violations)))
        }
        val constructionErrors = constructionErrors(tree)
        if (constructionErrors.isNotEmpty()) return RecipeResult.Rejected(constructionErrors)
        val parsedComponents = tree.required("components").map(components::component)
        val validation = AiRecipeValidator.validate(parsedComponents, true, context.maxTierDice)
        if (!validation.valid) {
            return RecipeResult.Rejected(validation.errors.map { RecipeRejection.RuleViolation(it) })
        }
        return RecipeResult.Accepted(
            Blueprint(context.blueprintId, parsedComponents),
            components.skin(tree.required("skin")),
            tree.optionalText("baseBlueprintId")?.let(::BlueprintId),
        )
    }

    private fun constructionErrors(tree: JsonNode): List<RecipeRejection> =
        tree.required("components").filter { it.required("type").textValue() == "WeaponComponent" }.mapNotNull {
            val normal = it.get("normalRangeFt")?.intValue() ?: 5
            val long = it.get("longRangeFt")?.intValue() ?: normal
            AiRecipeValidator.validateWeaponRange(Feet(normal), Feet(long))?.let { reason -> RecipeRejection.RuleViolation(reason) }
        }

    private fun malformedEmptyInput(): RecipeResult.Rejected = RecipeResult.Rejected(
        listOf(RecipeRejection.MalformedJson(IllegalArgumentException("Expected exactly one JSON value"))),
    )
}
