package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Sha256
import ai.aetherion.domain.SpellAreaSpec
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Path

class RuleGraphContractTest {
    private val dir = Path.of(System.getProperty("aetherion.root"), "data")
    private val hash = Sha256("69e104f9f8264f0a986e0ac8a66eccc3c8765649ab70c48667eead4974f6c30b")

    @Test
    fun verifiedGraph() {
        SqliteCatalogAdapter(dir.resolve("catalog-v2.sqlite"), hash).use { catalog ->
            val graph = ReviewedRuleGraph(catalog, dir.resolve("stage2-graph.sqlite"))
            assertEquals(11, graph.links(BlueprintId("spell:find-familiar")).size)
            assertEquals(8, graph.links(BlueprintId("gear:explorers-pack")).size)
            assertEquals(3, graph.parts(BlueprintId("gear:hunting-trap")).size)
            assertEquals(3, graph.parts(BlueprintId("gear:tinderbox")).size)
            val meteor = graph.area(BlueprintId("spell:meteor-swarm"))
            assertEquals(SpellAreaSpec.MultipleSpheres(4, Feet(40)), meteor?.spec)
            assertEquals(SpellAreaSpec.AdjoiningCubes(10, Feet(10)), graph.area(BlueprintId("spell:fire-storm"))?.spec)
            val panels = graph.area(BlueprintId("spell:wall-of-force"))?.spec as SpellAreaSpec.PanelsOrDomeOrGlobe
            assertEquals(0.25, panels.thicknessInches)
            assertNull(graph.area(BlueprintId("spell:shield")))
            assertThrows(StorageFailure.Integrity::class.java) { ReviewedRuleGraph(catalog, dir.resolve("catalog-v2.sqlite")) }
        }
    }

    @Test
    fun invalidShapeIsNeverAZeroFootSphere() {
        for (bad in listOf("[]", "[0]", "[-1]", "[1,2]", "[0.5]", "[true]", "[\"20\"]", "[2147483648]")) {
            assertThrows(IllegalArgumentException::class.java) { AreaReader(bad).read("SPHERE") }
        }
        assertThrows(IllegalStateException::class.java) { AreaReader("[10]").read("INVENTED") }
    }
}
