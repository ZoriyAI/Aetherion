package ai.aetherion.server

import ai.aetherion.catalog.CatalogFilter
import ai.aetherion.catalog.CatalogKeys
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CatalogAdmission
import com.fasterxml.jackson.databind.JsonNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

/** Catalog-backed integration checks; solver choices remain numeric and never create catalog rows. */
internal class ArchitectPortfolioReferencesTest {
    private val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")
    private val premise = "forest desert workshop container illusion necromancy"

    @Test
    fun admittedTopicRowsReachSelectionBeforeTheTwoPerFieldBudget() {
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val rows = rows(catalog, premise)
            val chosen = mutableListOf<Int>()
            for (topic in rows.map { it.second }.distinct()) {
                chosen += rows.indexOfFirst { row -> row.second == topic && chosen.none { rows[it].first == row.first } }
            }
            assertTrue(chosen.all { it >= 0 })
            var calls = 0
            val planner = PortfolioPlanner(
                PortfolioSolver { problem ->
                    calls++
                    assertEquals(rows.size, problem.rows.size)
                    assertEquals(6, problem.limit)
                    assertEquals(2, problem.familyLimit)
                    chosen.sorted()
                },
            )
            val context = trialJson.createObjectNode().put("premise", premise).put("person", "PRIVATE_PERSON")
            ArchitectReferences(catalog, file, planner).enrich(context)
            assertEquals(1, calls)
            val entries = context.required("settingReferences").required("entries")
            assertEquals(chosen.sorted().map { rows[it].first }, entries.map { it.required("id").asText() })
            assertEquals(6, entries.size())
            assertEquals(6, entries.map { it.required("id").asText() }.distinct().size)
            assertEquals(
                rows.map { it.second.code }.toSet(),
                entries.flatMap { it.required("properties").fields().asSequence().toList() }
                    .filter { it.key in setOf("environment", "category", "spell_school") }.map { it.value.asText() }.toSet(),
            )
            assertFalse("PRIVATE_PERSON" in context.required("settingReferences").toString())
        }
    }

    @Test
    fun disabledAndFailedPlannerKeepTheLegacyPerTopicCutoffAndFieldOrder() {
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val expected = legacyRows(catalog, premise)
            for (planner in listOf(PortfolioPlanner(null), PortfolioPlanner(PortfolioSolver { error("isolated solver failure") }))) {
                val context = trialJson.createObjectNode().put("premise", premise)
                ArchitectReferences(catalog, file, planner).enrich(context)
                val entries = context.required("settingReferences").required("entries")
                assertEquals(expected.map { it.first }, entries.map { it.required("id").asText() })
                assertEquals(
                    expected.map { it.second.code },
                    entries.map { entry ->
                        entry.required("properties").fields().asSequence()
                            .single { it.key in setOf("environment", "category", "spell_school") }.value.asText()
                    },
                )
            }
        }
    }

    @Test
    fun absentOrRejectedTopicsDoNotInvokeTheSolverOrAddReferences() {
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val planner = PortfolioPlanner(PortfolioSolver { error("no portfolio exists") })
            for (words in listOf("crystal void", "Не лес и не иллюзии", "No forest and no illusion")) {
                val context = trialJson.createObjectNode().put("premise", words)
                ArchitectReferences(catalog, file, planner).enrich(context)
                assertFalse(context.has("settingReferences"))
            }
        }
    }

    @Test
    fun configuredRealSolverCoversTwoTopicsPerFieldUsingExistingRowsOnly() {
        val solver = configuredSolver { key ->
            if (key == "AETHERION_ORTOOLS_PYTHON") System.getenv("AETHERION_TEST_ORTOOLS_PYTHON") else null
        }
        assumeTrue(solver != null, "Requires the isolated OR-Tools interpreter")
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val context = trialJson.createObjectNode().put("premise", premise)
            ArchitectReferences(catalog, file, PortfolioPlanner(requireNotNull(solver))).enrich(context)
            val entries = context.required("settingReferences").required("entries")
            assertEquals(6, entries.size())
            assertEquals(6, entries.map { it.required("id").asText() }.distinct().size)
            assertTopicCoverage(catalog, entries)
        }
    }

    private fun assertTopicCoverage(catalog: SqliteCatalogAdapter, entries: JsonNode) {
        val expected = ArchitectReferenceTopics.select(premise, "").groupBy { it.field }
        val search = catalog.discovery(file.resolveSibling("stage2-graph.sqlite"))
        for ((field, topics) in expected) {
            val selected = entries.filter { it.required("properties").has(field) }
            assertEquals(topics.map { it.code }.toSet(), selected.map { it.required("properties").required(field).asText() }.toSet())
            selected.forEach { entry ->
                val code = entry.required("properties").required(field).asText()
                val admitted = search.find(CatalogFilter.Term(field, code)).map { it.raw }.toSet()
                assertTrue(entry.required("id").asText() in admitted)
            }
        }
    }

    private fun rows(catalog: SqliteCatalogAdapter, words: String, legacy: Boolean = false): List<Pair<String, ArchitectReferenceTopic>> {
        val topics = ArchitectReferenceTopics.select(words, "")
        val seed = ArchitectReferencesScene.seed(words, "", topics)
        val search = catalog.discovery(file.resolveSibling("stage2-graph.sqlite"))
        return topics.flatMap { topic ->
            val ids = search.find(CatalogFilter.All(listOf(CatalogKeys.domain(topic.domain), CatalogFilter.Term(topic.field, topic.code))))
                .sortedBy { ArchitectReferencesScene.rank(seed, it.raw) }
            val admitted = (if (legacy) ids.take(2) else ids).mapNotNull { id ->
                val record = catalog.findRecord(id)
                if (record?.admission == CatalogAdmission.ACCEPTED && record.domain == topic.domain) id.raw to topic else null
            }
            if (legacy) admitted else admitted.distinctBy { it.first }.take(2)
        }
    }

    private fun legacyRows(catalog: SqliteCatalogAdapter, words: String) = rows(catalog, words, legacy = true)
        .groupBy { it.second.field }.values.flatMap { group -> group.distinctBy { it.first }.take(2) }.take(6)
}
