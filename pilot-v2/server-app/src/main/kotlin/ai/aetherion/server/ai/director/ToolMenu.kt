package ai.aetherion.server

import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

internal class ToolChoice(val tool: String, val domain: String, val arguments: JsonNode)

/** Criteria derive only from the current role's projection. No real names or user words enter any tool argument. */
internal class ToolMenu(
    scene: ObjectNode,
    config: RoleKnowledgeConfig,
    role: StoryRole,
    private val planner: PortfolioPlanner = AdvisoryPortfolio,
) {
    val options = buildMap<String, ToolChoice> {
        if (config.architectIdeas && role == StoryRole.ARCHITECT) addIdeas(scene)
        if (config.rulesMcp) addRules(scene)
        if (config.catalogMcp) addCatalog(scene)
        if (config.dnd5eApi || config.open5e) addProviders(scene, config)
    }

    fun query(scene: ObjectNode): String {
        val request = trialJson.createObjectNode()
        val current = scene.path("current")
        val words = if (current.isTextual) current.asText() else current.path("words").asText("")
        request.put("subject", words.ifBlank { scene.path("premise").asText("") }.take(800))
        request.put("intent", current.path("kind").asText(""))
        request.set<ObjectNode>("knowledgeMenu", trialJson.valueToTree(options.keys + "SKIP"))
        return request.toString()
    }

    private fun MutableMap<String, ToolChoice>.addIdeas(scene: ObjectNode) {
        if (!scene.path("sceneResidents").asBoolean() && !scene.path("localPassage").asBoolean()) return
        if (scene.path("placeReturn").asBoolean()) return
        val premise = scene.path("premise").asText("")
        val current = scene.path("current").asText("")
        val tags = ArchitectReferenceTopics.select(premise, current)
        val seed = ArchitectReferencesScene.seed(premise, current, tags)
        for (focus in ArchitectIdeas.Focus.entries) {
            put("LOCAL_IDEAS:" + focus.name, ToolChoice("LOCAL_IDEAS", focus.name, trialJson.nodeFactory.textNode(seed)))
        }
    }

    private fun MutableMap<String, ToolChoice>.addRules(scene: ObjectNode) {
        val topics = scene.path("rulesReference").path("cards").map { it.required("id").asText() }
        val nearby = topics.flatMap { related[it].orEmpty() }
        for (topic in (topics + nearby).distinct().take(10)) {
            val args = trialJson.valueToTree<JsonNode>(mapOf("topics" to listOf(topic)))
            put("MCP_RULES:$topic", ToolChoice("MCP_RULES", topic, args))
        }
    }

    /** Keep catalog families represented without sending premise text to the portfolio planner. */
    private fun MutableMap<String, ToolChoice>.addCatalog(scene: ObjectNode) {
        val current = scene.path("current")
        val words = if (current.isTextual) current.asText() else current.path("words").asText("")
        val premise = scene.path("premise").asText(scene.path("group").path("premise").asText(""))
        val topics = ArchitectReferenceTopics.select(premise, words)
        val selected = planner.select(
            PlanningScope.CATALOG,
            topics,
            limit = 6,
            familyLimit = 6,
            family = { it.field },
            topic = { it.code },
            identity = { "MCP_CATALOG:" + it.code },
            fallback = topics.take(6),
        )
        for (topic in selected) {
            val term = mapOf("field" to topic.field, "code" to topic.code)
            val args = trialJson.valueToTree<JsonNode>(mapOf("filter" to term, "locale" to "RU", "limit" to 3))
            put("MCP_CATALOG:" + topic.code, ToolChoice("MCP_CATALOG", topic.domain.name, args))
        }
    }

    private fun MutableMap<String, ToolChoice>.addProviders(scene: ObjectNode, config: RoleKnowledgeConfig) {
        val examples = scene.path("settingReferences").path("entries").toList() + scene.path("gmReferences").path("cards").toList()
        for ((domain, rows) in examples.groupBy { section(it.path("id").asText()) }) {
            if (domain == null) continue
            val ids = rows.map { it.required("id").textValue() }.distinct().take(6)
            val args = trialJson.valueToTree<JsonNode>(ids)
            if (config.dnd5eApi) put("DND5E_API:$domain", ToolChoice("DND5E_API", domain, args))
            if (config.open5e) put("OPEN5E:$domain", ToolChoice("OPEN5E", domain, args))
        }
    }

    private fun section(id: String) = when (id.substringBefore(':')) {
        "monster" -> "MONSTERS"
        "gear", "weapon", "armor" -> "EQUIPMENT"
        "spell" -> "SPELLS"
        else -> null
    }

    companion object {
        private val related = mapOf(
            "INFLUENCE" to listOf("ATTITUDE", "INSIGHT"),
            "TRAVEL" to listOf("FOOD_WATER", "WEATHER", "EXTENDED_TRAVEL"),
            "ATTITUDE" to listOf("INFLUENCE", "INSIGHT"),
            "HIDE" to listOf("LIGHT", "PASSIVE", "HIDE_END"),
            "SLOT" to listOf("RITUAL", "CONCENTRATION"),
            "REST_LONG" to listOf("INTERRUPT_REST", "EXHAUSTION"),
            "CRAFT" to listOf("TOOLS", "GEAR"),
            "ATTACK" to listOf("COVER", "OPPORTUNITY", "MASTERY"),
            "MARTIAL_ARTS" to listOf("MONK_WEAPONS", "MARTIAL_DIE"),
            "FLURRY_BLOWS" to listOf("MARTIAL_ARTS", "MONK_FOCUS"),
            "SEARCH" to listOf("PASSIVE", "LIGHT"),
        )
    }
}
