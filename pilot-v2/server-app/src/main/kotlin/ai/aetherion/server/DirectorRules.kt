package ai.aetherion.server

import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode

/** Bounded retrieval of reviewed summaries. Topic matching has no command or mechanical meaning. */
internal object DirectorRules {
    private const val RESOURCE = "/knowledge/srd-5.2.1-ru.tsv"
    private val cards by lazy {
        requireNotNull(javaClass.getResourceAsStream(RESOURCE)).bufferedReader().useLines { rows ->
            rows.map { row ->
                val (id, section, topics, rule) = row.split('\t')
                require(id.matches(Regex("[A-Z0-9_]+")) && rule.length in 20..360)
                Topic(id, Regex("(?iu)(?<![\\p{L}\\p{N}_])(?:$topics)"), mapOf("id" to id, "section" to section, "rule" to rule))
            }.toList().also { list -> require(list.map { it.id }.distinct().size == list.size) }
        }
    }

    fun index(): List<String> = cards.map { it.id }

    private val englishCards by lazy {
        val resource = "/knowledge/srd-5.2.1-en.tsv"
        requireNotNull(javaClass.getResourceAsStream(resource)).bufferedReader().useLines { rows ->
            rows.map { row ->
                val fields = row.split('\t')
                require(fields.size == 3)
                val (id, section, rule) = fields
                require(rule.length in 20..360)
                val original = cards.single { it.id == id }.card
                require(section == original["section"])
                id to mapOf("id" to id, "section" to section, "rule" to rule)
            }.toList().also { list ->
                require(list.size == cards.size && list.map { it.first }.toSet() == index().toSet())
            }.toMap()
        }
    }

    fun article(id: String, language: RuleLanguage = RuleLanguage.RU): Map<String, String> = when (language) {
        RuleLanguage.RU -> cards.single { it.id == id }.card
        RuleLanguage.EN -> englishCards.getValue(id)
    }

    fun rule(id: String, language: RuleLanguage = RuleLanguage.RU): String? =
        cards.singleOrNull { it.id == id }?.let { article(it.id, language)["rule"] }

    fun brief(role: StoryRole, scene: JsonNode): Map<String, Any> {
        val words = subject(scene)
        val explicit = cards.mapNotNull { topic -> topic.words.find(words)?.let { it.range.first to topic.id } }
            .sortedBy { it.first }.map { it.second }
        val primary = priority(role, scene)
        val chosen = if (role == StoryRole.GM && scene.path("current").path("kind").asText() == "QUESTION" && explicit.isNotEmpty()) {
            explicit.take(4)
        } else if (role == StoryRole.ARCHITECT) {
            (explicit + primary).distinct().take(2)
        } else {
            (explicit.take(3) + primary.take(2) + explicit + primary).distinct().take(5)
        }
        return mapOf(
            "edition" to "SRD-5.2.1",
            "usage" to "ADVISORY",
            "matched" to chosen.takeWhile { it in explicit }.size,
            "cards" to chosen.map { id -> article(id, RuleLanguage.from(scene)) },
        )
    }

    // Look only at current public input. Neither past conversations nor private records are search terms.
    private fun subject(scene: JsonNode): String {
        val current = scene.path("current")
        return when {
            current.isTextual -> current.asText()
            current.has("words") -> current.path("words").asText("")
            else -> scene.path("premise").asText("")
        }.take(2000).replace('ё', 'е').replace('Ё', 'Е')
    }

    private fun priority(role: StoryRole, scene: JsonNode): List<String> = when (role) {
        StoryRole.ADVANCEMENT, StoryRole.SERVICE_INTENT, StoryRole.ACCOUNT_REVIEW -> emptyList()
        StoryRole.ARCHITECT -> designTopics(scene)
        StoryRole.CHECK -> listOf("D20", "DC", "SAVE")
        StoryRole.TACTIC -> combatTopics(scene)
        StoryRole.ACTIVITY -> listOf("TURN", "D20")
        StoryRole.GM -> narratorTopics(scene)
    }

    private fun narratorTopics(scene: JsonNode) = when {
        scene.has("battle") -> combatTopics(scene)
        scene.has("localServices") -> listOf("HIRE", "INFLUENCE")
        else -> listOf("D20", "INFLUENCE", "SEARCH")
    }

    private fun designTopics(scene: JsonNode) = when {
        scene.has("serviceInquiry") -> listOf("HIRE", "ATTITUDE", "INFLUENCE")
        scene.has("placeReturn") -> listOf("ATTITUDE", "SEARCH")
        scene.has("localPassage") -> listOf("TRAVEL", "LIGHT", "HAZARDS")
        else -> listOf("ATTITUDE", "SEARCH", "LIGHT")
    }

    private fun combatTopics(scene: JsonNode): List<String> {
        if (scene.has("influence")) return listOf("INFLUENCE", "ATTITUDE", "INSIGHT")
        val battle = scene.path("battle")
        val legal = battle.path("legal").map { it.asText().substringBefore(':') }.toSet()
        return buildList {
            if (battle.path("reaction").asBoolean() || "RETREAT" in legal) add("OPPORTUNITY")
            if ("STAND" in legal || battle.path("members").any { it.path("prone").asBoolean() }) add("PRONE")
            if (scene.has("influenceTargets")) add("INFLUENCE")
            if ("DEATH_SAVE" in legal) add("DEATH")
            monkTopic(legal)?.let(::add)
            motionTopic(legal)?.let(::add)
            addAll(listOf("TURN", "ATTACK", "MOVEMENT"))
        }
    }

    private fun monkTopic(legal: Set<String>): String? = when {
        legal.any { it.startsWith("FLURRY_") || it.startsWith("FOLLOW_") } -> "FLURRY_BLOWS"
        legal.any { it.startsWith("ART_") || it.startsWith("BONUS_") || it.startsWith("ACCEPT_ART_") } -> "MARTIAL_ARTS"
        else -> null
    }

    private fun motionTopic(legal: Set<String>): String? = when {
        "CUNNING_DASH" in legal -> "CUNNING_ACTION"
        "STEP_OF_WIND" in legal -> "MONK_FOCUS"
        else -> null
    }

    private class Topic(val id: String, val words: Regex, val card: Map<String, String>)
}
