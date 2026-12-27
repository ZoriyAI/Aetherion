package ai.aetherion.server

import ai.aetherion.catalog.CatalogFilter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal class ArchitectReferencesTest {
    private val file = Path.of(System.getProperty("aetherion.root"), "data", "catalog-v2.sqlite")

    @Test
    fun selectedExamplesComeFromAcceptedTypedFactsAndDoNotChangeThePremise() {
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val context = trialJson.createObjectNode().put("premise", "Лес, мастерская инструментов и школа иллюзий")
            val original = context.deepCopy()
            ArchitectReferences(catalog, file).enrich(context)
            assertEquals(original, context.deepCopy().also { it.remove("settingReferences") })
            val entries = context.required("settingReferences").required("entries")
            assertTrue(entries.size() in 1..6)
            assertEquals(setOf("MONSTER", "GEAR", "SPELL"), entries.map { it.required("domain").asText() }.toSet())
            val search = catalog.discovery(file.resolveSibling("stage2-graph.sqlite"))
            entries.forEach { entry ->
                val id = BlueprintId(entry.required("id").asText())
                assertEquals(CatalogAdmission.ACCEPTED, requireNotNull(catalog.findRecord(id)).admission)
                assertEquals(search.text(id, "RU").name.substringBefore(" ("), entry.required("name").asText())
                val facts = entry.required("properties")
                val field = listOf("environment", "category", "spell_school").single { facts.has(it) }
                assertTrue(id in search.find(CatalogFilter.Term(field, facts.required(field).asText())))
            }
            val payload = context.required("settingReferences").toString()
            assertFalse(payload.contains("price", ignoreCase = true))
            assertFalse(payload.contains("cost", ignoreCase = true))
            assertFalse(payload.contains("hitPoints"))
            assertFalse(payload.contains(" ЗМ", ignoreCase = true))
        }
    }

    @Test
    fun unknownGenreEntityNamesAndRejectedSubjectsDoNotInventAFoundation() {
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val references = ArchitectReferences(catalog, file)
            for (premise in listOf("Космическая опера на станции", "Не хочу лес и иллюзии", "Unknown biome: crystal void")) {
                val context = trialJson.createObjectNode().put("premise", premise).put("person", "Лес Иллюзий")
                references.enrich(context)
                assertFalse(context.has("settingReferences"), premise)
            }
        }
    }

    @Test
    fun currentDestinationOverridesEarlierBiomeAndRefusalSurvives() {
        val desert = ArchitectReferenceTopics.select("Мир лесов", "Не лес, а пустыня")
        assertEquals(listOf("env:desert"), desert.map { it.code })
        assertTrue(ArchitectReferenceTopics.select("Лес", "Больше не хочу лес").isEmpty())
        assertTrue(ArchitectReferenceTopics.select("Школа иллюзий", "Мир без магии").isEmpty())
        assertEquals(
            ArchitectReferenceTopics.select("forest workshop illusion", ""),
            ArchitectReferenceTopics.select("лес мастерская иллюзия", ""),
        )
    }

    @Test
    fun sceneVarietyRotatesTheFoundationsButRetryAndHeroIdentityDoNot() {
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val references = ArchitectReferences(catalog, file)
            val worlds = listOf("Лес у реки", "Лес у озера", "Лес в тумане", "Лес среди руин", "Лес у скал")
            val selections = worlds.map { premise ->
                val context = trialJson.createObjectNode().put("premise", premise).put("person", "Первое имя")
                references.enrich(context)
                val retry = trialJson.createObjectNode().put("premise", premise).put("person", "Другое имя")
                    .put("validationError", "MALFORMED_JSON").put("operation", "different-retry")
                references.enrich(retry)
                assertEquals(context.required("settingReferences"), retry.required("settingReferences"))
                context.required("settingReferences").required("entries").map { it.required("id").asText() }.toSet()
            }
            assertTrue(selections.distinct().size >= 2)
        }
    }

    @Test
    fun ordinaryWordsAndNoMagicDoNotSelectSpellsOrForests() {
        assertTrue(ArchitectReferenceTopics.select("Лестница и вызов на дуэль", "").isEmpty())
        val city = ArchitectReferenceTopics.select("Город без магии", "")
        assertEquals(listOf("env:urban"), city.map { it.code })
        assertEquals(listOf("env:urban"), ArchitectReferenceTopics.select("Город и школа иллюзий", "Без магии").map { it.code })
    }

    @Test
    fun ordinaryTransformationsCharmAndEmbodimentDoNotImplyMagic() {
        val premise = "Преобразование чертежа, очарование музыки и воплощение замысла"
        assertTrue(ArchitectReferenceTopics.select(premise, "").isEmpty())
        assertTrue(ArchitectReferenceTopics.select("", premise).isEmpty())
    }

    @Test
    fun ambiguousRussianSchoolsNeedExplicitSchoolMarkers() {
        val schools = mapOf(
            "Школа преобразования" to "transmutation",
            "Школа очарования" to "enchantment",
            "Школа воплощения" to "evocation",
        )
        schools.forEach { (russian, english) ->
            val expected = listOf("school:$english")
            assertEquals(expected, ArchitectReferenceTopics.select(russian, "").map { it.code })
            assertEquals(expected, ArchitectReferenceTopics.select(english, "").map { it.code })
            assertTrue(ArchitectReferenceTopics.select(russian, "Без магии").isEmpty())
        }
    }
}
