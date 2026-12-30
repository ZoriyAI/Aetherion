package ai.aetherion.server

import ai.aetherion.catalog.CatalogFilter
import ai.aetherion.catalog.CatalogKeys
import ai.aetherion.catalog.CatalogSearch
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.MonsterFacts
import ai.aetherion.domain.SpellFacts
import com.fasterxml.jackson.databind.node.ObjectNode
import java.nio.file.Path

/** Optional prototype examples: no campaign objects, prices, secrets or mechanical authority. */
internal class ArchitectReferences(private val catalog: SqliteCatalogAdapter, private val catalogPath: Path) {
    fun enrich(context: ObjectNode) {
        val topics = ArchitectReferenceTopics.select(context.path("premise").asText(""), context.path("current").asText(""))
        if (topics.isEmpty()) return
        val seed = ArchitectReferencesScene.seed(context.path("premise").asText(""), context.path("current").asText(""), topics)
        val search = catalog.discovery(catalogPath.resolveSibling("stage2-graph.sqlite"))
        val entries = topics.groupBy { it.field }.values.flatMap { group ->
            group.flatMap { examples(it, search, seed) }.distinctBy { it["id"] }.take(2)
        }.take(6)
        if (entries.isNotEmpty()) {
            context.set<ObjectNode>(
                "settingReferences",
                trialJson.valueToTree(
                    mapOf("usage" to "ADVISORY_OPTIONAL", "source" to "catalog-v2", "edition" to "srd-2024", "entries" to entries),
                ),
            )
        }
    }

    private fun examples(topic: ArchitectReferenceTopic, search: CatalogSearch, seed: String): List<Map<String, Any>> {
        if (topic.code !in search.dictionary[topic.field].orEmpty()) return emptyList()
        val filter = CatalogFilter.All(
            listOf(CatalogKeys.domain(topic.domain), CatalogFilter.Term(topic.field, topic.code)),
        )
        return search.find(filter).sortedBy { ArchitectReferencesScene.rank(seed, it.raw) }.take(2).mapNotNull { id ->
            val record = catalog.findRecord(id) ?: return@mapNotNull null
            if (record.admission != CatalogAdmission.ACCEPTED || record.domain != topic.domain) return@mapNotNull null
            mapOf(
                "id" to id.raw,
                "domain" to record.domain.name,
                "name" to search.text(id, "RU").name.substringBefore(" ("),
                "properties" to properties(record, topic),
            )
        }
    }

    private fun properties(record: CatalogRecord, topic: ArchitectReferenceTopic): Map<String, Any> = buildMap {
        put(topic.field, topic.code)
        record.facts.equipment?.weightLb?.let { put("weightLb", it.value) }
        record.facts.monster?.let { putAll(monsterProperties(it)) }
        record.facts.spell?.let { putAll(spellProperties(it)) }
    }

    private fun monsterProperties(monster: MonsterFacts): Map<String, Any> = buildMap {
        monster.size?.let { put("size", it.name) }
        monster.creatureType?.let { put("creatureType", it.name) }
        monster.walk?.let { put("walkFt", it.value) }
        monster.swim?.let { put("swimFt", it.value) }
        monster.fly?.let { put("flyFt", it.value) }
    }

    private fun spellProperties(spell: SpellFacts): Map<String, Any> = buildMap {
        put("level", spell.circle)
        put("ritual", spell.ritual)
        put("concentration", spell.concentration)
        spell.components?.let { put("components", it.map { component -> component.name }.sorted()) }
    }
}
