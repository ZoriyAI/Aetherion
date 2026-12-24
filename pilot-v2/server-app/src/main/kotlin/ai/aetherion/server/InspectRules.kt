package ai.aetherion.server

import ai.aetherion.catalog.ReviewedRuleGraph
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import java.nio.file.Path

/** Operator-only evidence. Never a player projection. */
internal fun inspectRules(args: Array<String>) {
    require(args.size == 4) { "--inspect catalog-file graph-file blueprint-id" }
    SqliteCatalogAdapter(Path.of(args[1]), expectedCatalogHash()).use { catalog ->
        val graph = ReviewedRuleGraph(catalog, Path.of(args[2]))
        val id = BlueprintId(args[3])
        val record = requireNotNull(catalog.findRecord(id))
        println("Admission: " + record.admission)
        println("Range: " + record.facts.spell?.range)
        println("Area: " + graph.area(id))
        println("Parts: " + graph.parts(id))
        println("Links: " + graph.links(id))
    }
}
