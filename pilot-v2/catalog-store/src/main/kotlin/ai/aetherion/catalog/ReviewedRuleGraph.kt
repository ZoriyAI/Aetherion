package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.MaterialId
import ai.aetherion.domain.PartId
import ai.aetherion.domain.RelationKind
import ai.aetherion.domain.ReviewedArea
import ai.aetherion.domain.ReviewedLink
import ai.aetherion.domain.ReviewedPart
import ai.aetherion.domain.RuleGraph
import ai.aetherion.domain.Sha256
import java.nio.file.Path
import java.sql.ResultSet

/** Eagerly check all endpoints. Links are evidence, not admission into combat. */
class ReviewedRuleGraph(catalog: CatalogRepository, path: Path) : RuleGraph {
    private val partIndex = mutableMapOf<BlueprintId, MutableList<ReviewedPart>>()
    private val linkIndex = mutableMapOf<BlueprintId, MutableList<ReviewedLink>>()
    private val areas = mutableMapOf<BlueprintId, ReviewedArea>()

    init {
        val pin = checkNotNull(javaClass.getResourceAsStream("/stage2-graph.json")).bufferedReader().use {
            CatalogJsonFacts.node(it.readText())
        }
        require(catalog.identity.fileSha256 == Sha256(pin.required("base").textValue()))
        openCatalog(path, Sha256(pin.required("graph").textValue())).use { connection ->
            connection.createStatement().use { stmt ->
                stmt.executeQuery("SELECT * FROM entity_parts ORDER BY entity_id, part_id").use { readParts(it, catalog) }
                stmt.executeQuery("SELECT * FROM entity_relations ORDER BY source, kind, target").use { readLinks(it, catalog) }
                stmt.executeQuery("SELECT * FROM spell_areas").use { readAreas(it, catalog) }
            }
        }
    }

    private fun readParts(rows: ResultSet, catalog: CatalogRepository) {
        while (rows.next()) {
            val id = BlueprintId(rows.getString("entity_id"))
            requireNotNull(catalog.findRecord(id))
            partIndex.getOrPut(id) { mutableListOf() }.add(
                ReviewedPart(PartId(rows.getString("part_id")), rows.getString("material_id")?.let(::MaterialId), rows.getInt("page")),
            )
        }
    }

    private fun readLinks(rows: ResultSet, catalog: CatalogRepository) {
        while (rows.next()) {
            val source = BlueprintId(rows.getString("source"))
            val target = BlueprintId(rows.getString("target"))
            requireNotNull(catalog.findRecord(source))
            requireNotNull(catalog.findRecord(target))
            val link = ReviewedLink(RelationKind.valueOf(rows.getString("kind")), target, rows.getInt("page"))
            linkIndex.getOrPut(source) { mutableListOf() }.add(link)
        }
    }

    private fun readAreas(rows: ResultSet, catalog: CatalogRepository) {
        while (rows.next()) {
            val key = BlueprintId(rows.getString("entity_id"))
            requireNotNull(catalog.findRecord(key)?.facts?.spell?.range)
            val spec = AreaReader(rows.getString("args")).read(rows.getString("kind"))
            areas[key] = ReviewedArea(spec, rows.getInt("page"))
        }
    }

    override fun parts(id: BlueprintId) = partIndex[id].orEmpty().toList()
    override fun links(id: BlueprintId) = linkIndex[id].orEmpty().toList()
    override fun area(id: BlueprintId) = areas[id]
}
