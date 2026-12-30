package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.math.BigDecimal

class CatalogDiscoveryTest {
    private val path = referenceCatalogPath()
    private val catalog = SqliteCatalogAdapter(path, referenceCatalogHash)
    private val search = catalog.discovery(path.resolveSibling("stage2-graph.sqlite"))

    @AfterEach
    fun closeCatalog() = catalog.close()

    @Test
    fun `all seven domains preserve the exact source and admission populations`() {
        val populations = mapOf(
            "armor" to (13 to 13),
            "gear" to (149 to 149),
            "magic_item" to (753 to 0),
            "monster" to (331 to 255),
            "rule_taxonomy" to (659 to 0),
            "spell" to (339 to 339),
            "weapon" to (38 to 38),
        )
        assertEquals(populations.keys.map { "domain:$it" }.toSet(), search.dictionary.getValue("domain"))
        populations.forEach { (domain, counts) ->
            val filter = CatalogFilter.Term("domain", "domain:$domain")
            assertEquals(counts.first, search.find(filter, includeReferences = true).size, domain)
            assertEquals(counts.second, search.find(filter).size, domain)
        }
        val domains = CatalogFilter.AnyOf(populations.keys.map { CatalogFilter.Term("domain", "domain:$it") })
        val all = search.find(domains, includeReferences = true)
        assertEquals(2282, all.size)
        assertEquals(all.map { it.raw }.sorted(), all.map { it.raw })
        assertEquals(all.size, all.distinct().size)
        assertEquals(794, search.find(domains).size)
    }

    @Test
    fun `medium armor combines category numeric bounds and explicit absence of disadvantage`() {
        val filter = CatalogFilter.All(
            listOf(
                CatalogFilter.Term("category", "armor:medium"),
                CatalogFilter.Term("stealth_disadvantage", "false"),
                CatalogFilter.Range("base_ac", BigDecimal("13"), BigDecimal("14")),
                CatalogFilter.Range("base_cost_cp", max = BigDecimal("40000")),
            ),
        )
        assertEquals(discoveryIds("armor:breastplate", "armor:chain-shirt"), search.find(filter))
        assertEquals(emptySet<String>(), search.dictionary.getValue("base_ac"))
        assertEquals(emptySet<String>(), search.dictionary.getValue("base_cost_cp"))
    }

    @Test
    fun `nested alternatives combine weapon properties independently of names`() {
        val properties = CatalogFilter.AnyOf(
            listOf(CatalogFilter.Term("weapon_property", "light"), CatalogFilter.Term("weapon_property", "finesse")),
        )
        val both = CatalogFilter.All(
            listOf(CatalogFilter.Term("weapon_property", "light"), CatalogFilter.Term("weapon_property", "finesse")),
        )
        val filter = CatalogFilter.All(listOf(CatalogFilter.Term("domain", "domain:weapon"), properties))
        assertEquals(11, search.find(filter).size)
        assertEquals(discoveryIds("weapon:dagger", "weapon:scimitar", "weapon:shortsword"), search.find(both))
    }

    @Test
    fun `magic nature retains all four codes without inventing nonmagical facts`() {
        val counts = mapOf("confirmed_yes" to 754, "confirmed_no" to 0, "unknown" to 530, "not_applicable" to 998)
        assertEquals(counts.keys, search.dictionary.getValue("magic_nature"))
        counts.forEach { (code, count) ->
            assertEquals(count, search.find(CatalogFilter.Term("magic_nature", code), includeReferences = true).size)
        }
        val negated = search.find(CatalogFilter.Not(CatalogFilter.Term("magic_nature", "confirmed_yes")), true)
        val unknown = search.find(CatalogFilter.Term("magic_nature", "unknown"), true)
        assertTrue(negated.intersect(unknown.toSet()).isEmpty())
    }

    @Test
    fun `metal hierarchy includes verified steel parts but missing material stays unknown`() {
        val metal = CatalogFilter.Term("material", "mat:metal")
        assertEquals(discoveryIds("gear:hunting-trap", "gear:tinderbox"), search.find(metal))
        val nonmetal = search.find(CatalogFilter.Not(metal), includeReferences = true)
        assertFalse(BlueprintId("armor:breastplate") in nonmetal)
        assertFalse(BlueprintId("gear:hunting-trap") in nonmetal)
        val notDisadvantaged = search.find(CatalogFilter.Not(CatalogFilter.Term("stealth_disadvantage", "true")), true)
        assertTrue(BlueprintId("armor:breastplate") in notDisadvantaged)
        assertFalse(BlueprintId("gear:hunting-trap") in notDisadvantaged)
    }

    @Test
    fun `invalid conditions reject the complete request even after a matching alternative`() {
        val invalid = listOf(
            CatalogFilter.Term("invented", "false"),
            CatalogFilter.Term("domain", "domain:invented"),
            CatalogFilter.Term("domain", "armor:medium"),
            CatalogFilter.Term("base_ac", "14"),
            CatalogFilter.Range("domain", min = BigDecimal.ONE),
        )
        invalid.forEach { bad ->
            val query = CatalogFilter.AnyOf(listOf(CatalogFilter.Term("domain", "domain:weapon"), bad))
            assertThrows(IllegalArgumentException::class.java) { search.find(query, includeReferences = true) }
        }
        assertThrows(IllegalArgumentException::class.java) {
            CatalogFilter.Range("base_ac", BigDecimal("15"), BigDecimal("14"))
        }
    }

    @Test
    fun `translation and identical horse names preserve distinct stable identities`() {
        val filter = CatalogFilter.Term("category", "armor:medium")
        val before = search.find(filter)
        val breastplate = BlueprintId("armor:breastplate")
        assertEquals("Кираса", search.text(breastplate, "ru").name)
        assertEquals("Breastplate", search.text(breastplate, "en").name)
        assertNotEquals(search.text(breastplate, "ru").description, search.text(breastplate, "en").description)
        val horses = discoveryIds("gear:warhorse", "monster:warhorse")
        assertEquals(2, horses.distinct().size)
        assertEquals(listOf("Боевой конь", "Боевой конь"), horses.map { search.text(it, "ru").name })
        assertEquals(listOf("Warhorse", "Warhorse"), horses.map { search.text(it, "en").name })
        assertEquals(before, search.find(filter))
    }
}

private fun discoveryIds(vararg values: String): List<BlueprintId> = values.map(::BlueprintId)
