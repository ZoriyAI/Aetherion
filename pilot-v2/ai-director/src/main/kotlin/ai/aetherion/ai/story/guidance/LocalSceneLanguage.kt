package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode

/** Constrain only generated scene prose. Player input, saved names and protocol keys are not rewritten. */
internal object LocalSceneLanguage {
    private val DRAFT_PROSE = StoryRole.ARCHITECT.fields +
        listOf("secondPerson", "secondNeed", "thirdPerson", "thirdNeed", "personRole", "secondRole", "thirdRole")

    fun constrain(role: StoryRole, field: String, data: JsonNode, schema: Map<String, Any>): Map<String, Any> {
        if ("enum" in schema || "pattern" in schema) return schema
        val letters = alphabet(locale(role, field, data))
            ?: LocalOpeningSpellingStory.premiseAlphabet(role, field, data)
            ?: return schema
        val correction = LocalOpeningSpellingStory.correctionPattern(role, field, data, letters)
        val pattern = if (correction != null) {
            correction
        } else if ("maxLength" in schema) {
            "^[$letters .’'-]{0,${schema["maxLength"]}}$"
        } else {
            "^[$letters 0-9.,!?«»“”’'():…–—-]*$"
        }
        return schema + ("pattern" to pattern)
    }

    private fun locale(role: StoryRole, field: String, data: JsonNode) = when {
        LocalResidentRolesStory.enabled(role, data) && LocalResidentRolesStory.isRoleField(field) ->
            data.at("/worldTerms/locale").asText()
        field in DRAFT_PROSE && LocalPlaceHistoryStory.hasPast(role, data) -> data.at("/worldTerms/locale").asText()
        role == StoryRole.GM && field in setOf("reply", "development") -> voiceLocale(data)
        else -> ""
    }

    private fun voiceLocale(data: JsonNode) = when {
        LocalStorySchema.threadDecision(data) -> data.path("locale").asText()
        data.at("/current/kind").asText() in setOf("FREE", "QUESTION") -> data.at("/group/worldTerms/locale").asText()
        else -> ""
    }

    fun alphabet(locale: String) = when (locale) {
        "RU" -> "А-Яа-яЁё"
        "EN" -> "A-Za-z"
        else -> null
    }
}
