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
        val pinned = topics.distinct().take(10)
        val links = topics.distinct().flatMap { source -> related[source].orEmpty().map { RuleLink(source, it) } }
        val optional = selectRuleLinks(pinned, links, 10 - pinned.size, planner)
        for (topic in pinned + optional) {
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

/** One admitted related card may support several reviewed source cards; its display identity stays unique. */
private data class RuleLink(val source: String, val id: String)

/**
 * Direct reviewed cards are pinned by [ToolMenu]. Only surplus related links use [PortfolioPlanner].
 * Row ownership is not display coverage: every displayed ID represents all its admitted source links.
 * Reject alias-only improvements, retain the exact unique-prefix fallback, and restore original display order.
 */
private fun selectRuleLinks(pinned: List<String>, links: List<RuleLink>, room: Int, planner: PortfolioPlanner): List<String> {
    if (room == 0) return emptyList()
    val candidates = links.filterNot { it.id in pinned }.distinct()
    val unique = candidates.distinctBy { it.id }
    val fallback = unique.take(room)
    if (unique.size <= room || !planner.enabled) return fallback.map { it.id }
    val covered = { chosen: List<RuleLink> -> coveredRuleSources(pinned, links, chosen) }
    val fixed = covered(emptyList())
    val baseline = covered(fallback).size
    val possibleGain = unique.map { (covered(listOf(it)) - fixed).size }.sortedDescending().take(room).sum()
    val upper = minOf(covered(unique).size, fixed.size + possibleGain)
    if (baseline >= upper) return fallback.map { it.id }
    val proposed = planner.select(
        PlanningScope.RULE_LINKS,
        candidates,
        room,
        room,
        family = { it.source },
        topic = { it.id },
        identity = { it.id },
        fallback = fallback,
    )
    if (proposed === fallback) return fallback.map { it.id }
    if (covered(proposed).size <= baseline) {
        reportUnchangedRuleCoverage(candidates.size, fallback.size)
        return fallback.map { it.id }
    }
    val selected = proposed.map { it.id }.toSet()
    return unique.filter { it.id in selected }.map { it.id }
}

/** Numeric row improvement is not proof of applied display coverage; no card IDs enter diagnostics. */
private fun reportUnchangedRuleCoverage(candidates: Int, selected: Int) {
    System.getLogger(ToolMenu::class.java.name).log(
        System.Logger.Level.INFO,
        "component=optimizer scope=RULE_LINKS reason=DISPLAY_COVERAGE_UNCHANGED candidates=$candidates selected=$selected",
    )
}

/** Every admitted relation counts, including aliases and related cards already present in the pinned prefix. */
private fun coveredRuleSources(pinned: List<String>, links: List<RuleLink>, chosen: List<RuleLink>): Set<String> {
    val shown = pinned.toSet() + chosen.map { it.id }
    return links.filter { it.id in shown }.map { it.source }.toSet()
}
