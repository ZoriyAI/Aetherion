package ai.aetherion.ai

import ai.aetherion.domain.Blueprint
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.DiceCount
import ai.aetherion.rules.AiRecipeValidator

/** Untrusted AI text enters the application only through this validation boundary. */
interface AiRecipePort {
    fun decode(json: String, context: RecipeContext): RecipeResult
}

data class RecipeContext(val blueprintId: BlueprintId, val maxTierDice: DiceCount = DiceCount(2))

data class DiegeticSkin(
    val nameRu: String,
    val nameEn: String,
    val descriptionRu: String,
    val descriptionEn: String,
    val modelGlb: String? = null,
    val worldStyle: String? = null,
)

sealed interface RecipeResult {
    data class Accepted(val blueprint: Blueprint, val skin: DiegeticSkin, val baseBlueprintId: BlueprintId?) : RecipeResult

    data class Rejected(val errors: List<RecipeRejection>) : RecipeResult
}

sealed interface RecipeRejection {
    data class MalformedJson(val cause: Throwable) : RecipeRejection
    data class SchemaMismatch(val violations: List<SchemaViolation>) : RecipeRejection
    data class RuleViolation(val reason: AiRecipeValidator.Rejection) : RecipeRejection
    data class InvalidComponent(val cause: IllegalArgumentException) : RecipeRejection
    data class AdapterFailure(val cause: RuntimeException) : RecipeRejection
    data object SizeLimitExceeded : RecipeRejection
}

data class SchemaViolation(val instanceLocation: String, val keyword: String)

/** Parser resource limits are transport policy, independent of game mechanics. */
data class RecipeJsonLimits(
    val maxBytes: Int = 65_536,
    val maxNestingDepth: Int = 16,
    val maxStringLength: Int = 1_024,
    val maxNumberLength: Int = 32,
) {
    init {
        require(maxBytes > 0 && maxNestingDepth > 0 && maxStringLength > 0 && maxNumberLength > 0)
    }
}
