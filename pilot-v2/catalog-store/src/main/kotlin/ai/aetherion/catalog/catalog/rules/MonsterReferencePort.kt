package ai.aetherion.catalog

import ai.aetherion.domain.MonsterActionFact

/** Reference text is available outside the rules engine and cannot grant an executable action. */
data class ReviewedActionText(val name: String, val description: String)

fun interface MonsterReferencePort {
    fun referenceText(action: MonsterActionFact): ReviewedActionText?
}
