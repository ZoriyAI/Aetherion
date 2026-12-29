package ai.aetherion.ai

import com.fasterxml.jackson.databind.JsonNode

/** Role-scoped structured response contracts, independent of the HTTP transport. */
internal object LocalStorySchema {
    fun fields(role: StoryRole, data: JsonNode): List<String> {
        if (role == StoryRole.ACCOUNT_REVIEW) return LocalAccountStory.positions(data)
        if (role.evidenceOnly) return role.fields
        if (data.has("knowledgeMenu")) return listOf("request")
        if (LocalWorkStory.isAssessment(role, data)) return LocalWorkStory.FIELDS
        if (LocalServiceStory.isInquiry(role, data)) return LocalServiceStory.FIELDS
        val baseFields = baseFields(role, data)
        return baseFields + LocalResidentRolesStory.fields(role, data, baseFields) +
            if (LocalPlaceHistoryStory.hasPast(role, data)) LocalPlaceHistoryStory.PAST_FIELDS else emptyList()
    }

    private fun baseFields(role: StoryRole, data: JsonNode): List<String> = when {
        LocalInfluenceStory.isVoice(role, data) -> LocalInfluenceStory.LINES
        LocalInfluenceStory.isAssessment(role, data) -> LocalInfluenceStory.FIELDS
        LocalPlaceHistoryStory.isReturn(role, data) -> LocalPlaceHistoryStory.RETURN_FIELDS
        role != StoryRole.ARCHITECT -> role.fields
        data.path("localPassage").asBoolean() -> LocalJourneyStory.PASSAGE_FIELDS
        data.path("sceneResidents").asBoolean() -> role.fields + NEIGHBOURS
        else -> role.fields
    }

    fun tokenLimit(role: StoryRole, data: JsonNode) = when {
        role == StoryRole.ACCOUNT_REVIEW -> 96
        role.evidenceOnly -> 48
        data.has("knowledgeMenu") -> 72
        LocalWorkStory.isAssessment(role, data) -> 320
        LocalInfluenceStory.isVoice(role, data) -> 240
        LocalInfluenceStory.isAssessment(role, data) -> 128
        role in setOf(StoryRole.TACTIC, StoryRole.ACTIVITY) -> 160
        else -> 900
    }

    fun field(role: StoryRole, field: String, data: JsonNode): Map<String, Any> {
        if (role == StoryRole.ACCOUNT_REVIEW) return LocalAccountStory.field(field, data)
        if (role == StoryRole.ADVANCEMENT) return LocalAdvancementStory.field(data)
        if (role == StoryRole.SERVICE_INTENT) return mapOf("type" to "string", "enum" to listOf("SELF", "NEITHER", "OTHER"))
        if (data.has("knowledgeMenu")) {
            return mapOf("type" to "string", "enum" to data.required("knowledgeMenu").map { it.textValue() })
        }
        return LocalSceneLanguage.constrain(role, field, data, draftField(role, field, data))
    }

    /** The draft parser owns complete prose validation; only explicit protocol bounds constrain decoding. */
    private fun draftField(role: StoryRole, field: String, data: JsonNode): Map<String, Any> {
        LocalResidentRolesStory.fieldSchema(role, field, data)?.let { return it }
        return if (LocalPlaceHistoryStory.hasPast(role, data) && field in RESIDENT_NAMES) {
            mapOf("type" to "string", "maxLength" to 40)
        } else {
            sceneField(role, field, data)
        }
    }

    private fun sceneField(role: StoryRole, field: String, data: JsonNode): Map<String, Any> {
        if (field == "development" && LocalAccountStory.restating(role, data)) return mapOf("type" to "string", "enum" to listOf(""))
        if (LocalWorkStory.isAssessment(role, data)) return LocalWorkStory.fieldSchema(field, data)
        if (LocalServiceStory.isInquiry(role, data)) return LocalServiceStory.fieldSchema(field, data)
        if (LocalInfluenceStory.isAssessment(role, data) || LocalInfluenceStory.isVoice(role, data)) {
            return LocalInfluenceStory.fieldSchema(field)
        }
        LocalPlaceHistoryStory.fieldSchema(role, field, data)?.let { return it }
        val allowed = choices(role, field, data)
        return if (allowed == null) mapOf("type" to "string") else mapOf("type" to "string", "enum" to allowed)
    }

    fun threadDecision(data: JsonNode): Boolean {
        val line = data.path("current")
        return line.path("kind").asText() in setOf("FOLLOW", "DECLINE") && line.path("thread").asText() in setOf("CENTRAL", "SIDE")
    }

    private fun choices(role: StoryRole, field: String, data: JsonNode) = when (role) {
        StoryRole.ADVANCEMENT, StoryRole.SERVICE_INTENT, StoryRole.ACCOUNT_REVIEW -> null
        StoryRole.ARCHITECT -> LocalJourneyStory.architectChoices(field, data)
        StoryRole.GM -> narratorChoices(field, data)
        StoryRole.CHECK -> CHECK_ENUMS[field]
        StoryRole.TACTIC -> LocalInfluenceStory.choices(data)
        StoryRole.ACTIVITY -> activityChoices(field, data)
    }

    private fun narratorChoices(field: String, data: JsonNode) = when {
        isQuestion(data) -> questionChoices(field, data)
        field == "kind" && LocalAccountStory.restating(StoryRole.GM, data) -> listOf("SCENE", "ASK")
        field == "kind" && threadDecision(data) -> listOf("SCENE")
        field == "kind" && LocalJourneyStory.freeScene(StoryRole.GM, data) -> listOf("SCENE", "ASK", "RULE")
        else -> NARRATOR_ENUMS[field]
    }

    private fun activityChoices(field: String, data: JsonNode): List<String>? {
        if (field != "kind") return null
        return data.path("activities").map { it.asText() }
            .filter { it in ACTIVITIES || it == "WORK" && LocalWorkStory.available(data) }.distinct() + listOf("NONE", "ASK")
    }

    private fun questionChoices(field: String, data: JsonNode): List<String>? {
        if (data.path("answerOnly").asBoolean()) return if (field == "kind") listOf("ANSWER") else QUESTION_ENUMS[field]
        if (data.has("articleKeys")) {
            return when (field) {
                "kind" -> listOf("ANSWER")
                "reply" -> data.path("articleKeys").map { it.asText() }
                else -> listOf("")
            }
        }
        if (field != "kind") return QUESTION_ENUMS[field]
        val market = data.path("marketTopics").fieldNames().asSequence()
            .filter { it.matches(Regex("(PRICE|RECEIPT):weapon:[a-z-]+")) }.toList()
        val memory = data.path("memoryTopics").fieldNames().asSequence().filter { it in LocalJourneyStory.MEMORY_TOPICS }.toList()
        val news = data.path("newsTopics").fieldNames().asSequence().filter { it in LocalPlaceHistoryStory.NEWS_TOPICS }.toList()
        val quotes = data.path("quoteKeys").map { it.asText() }.filter { it.matches(Regex("(WORDS|REPLY)_[1-9][0-9]?")) }
        return quotes + "ANSWER" + market + memory + news + LocalServiceStory.topics(data)
    }

    private fun isQuestion(data: JsonNode) = data.path("current").path("kind").asText() == "QUESTION"

    private val NARRATOR_ENUMS = mapOf("kind" to listOf("SCENE", "ANSWER", "ASK", "RULE"))
    private val RESIDENT_NAMES = setOf("person", "secondPerson", "thirdPerson")
    private val NEIGHBOURS = listOf("secondPerson", "secondNeed", "thirdPerson", "thirdNeed")
    private val ACTIVITIES =
        setOf("SHORT", "LONG", "DUEL", "DUEL_OPENING", "DUEL_SECOND", "DUEL_THIRD", "BUY_OPENING", "BUY_SECOND", "BUY_THIRD") +
            LocalJourneyStory.JOURNEY_ACTIVITIES + LocalServiceStory.ACTIVITIES
    private val QUESTION_ENUMS = mapOf("development" to listOf(""))
    private val CHECK_ENUMS = mapOf(
        "skill" to listOf(
            "ATHLETICS", "ACROBATICS", "SLEIGHT_OF_HAND", "STEALTH",
            "ARCANA", "HISTORY", "INVESTIGATION", "NATURE", "RELIGION",
            "ANIMAL_HANDLING", "INSIGHT", "MEDICINE", "PERCEPTION", "SURVIVAL",
            "DECEPTION", "INTIMIDATION", "PERFORMANCE", "PERSUASION", "NONE",
        ),
        "ability" to listOf("STR", "DEX", "CON", "INT", "WIS", "CHA", ""),
        "dc" to (5..30).map(Int::toString) + "",
    )
}
