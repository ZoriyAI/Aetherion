package ai.aetherion.catalog

import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.MagicNature
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class FullCatalogProjectionTest {
    @Test
    fun `all 2282 real identifiers resolve with exact metadata and facts`() = withRealCatalog {
            source,
            catalog,
        ->
        val records = source.projected(catalog)
        assertEquals(2282, source.ids.size)
        assertEquals(953, source.equipment.size)
        assertEquals(331, source.monsters.size)
        assertEquals(339, source.spells.size)
        assertEquals(source.entities.keys, records.keys)
        assertEquals(2282L, catalog.diagnostics().entityCount)
        records.forEach { (id, record) ->
            val row = source.entities.getValue(id)
            assertEquals(id, record.id)
            assertEquals(CatalogDomain.valueOf(row.text("domain").uppercase()), record.domain, id.raw)
            assertEquals(CatalogAdmission.valueOf(row.text("admission").uppercase()), record.admission, id.raw)
            assertEquals(MagicNature.valueOf(row.text("magic_nature").uppercase()), record.magicNature, id.raw)
            assertSourceIdentity(row)
            assertStructuredFacts(source, record)
        }
        assertEquals(expectedDomainCounts, records.values.groupingBy { it.domain }.eachCount())
    }

    @Test
    fun `magical reference and imported representations retain their fact scope`() = withRealCatalog {
            source,
            catalog,
        ->
        val records = source.projected(catalog).values
        val magic = records.filter { it.domain == CatalogDomain.MAGIC_ITEM }
        assertEquals(753, magic.size)
        magic.forEach {
            assertEquals(CatalogAdmission.REFERENCE, it.admission)
            assertEquals(MagicNature.CONFIRMED_YES, it.magicNature)
        }
        val reference = records.filter { it.domain == CatalogDomain.RULE_TAXONOMY }
        assertEquals(659, reference.size)
        reference.forEach {
            assertEquals(CatalogAdmission.REFERENCE, it.admission)
            assertEquals(MagicNature.NOT_APPLICABLE, it.magicNature)
            assertNull(it.facts.equipment)
            assertNull(it.facts.monster)
            assertNull(it.facts.spell)
        }
        val monsterReferences = records.count {
            it.domain == CatalogDomain.MONSTER && it.admission == CatalogAdmission.REFERENCE
        }
        assertEquals(76, monsterReferences)
        assertEquals(794, records.count { it.admission == CatalogAdmission.ACCEPTED })
        assertFalse(records.any { it.admission == CatalogAdmission.REJECTED })
    }

    private fun assertSourceIdentity(row: SourceCatalogRow) {
        listOf("entity_id", "legacy_key", "domain", "category", "name_ru", "name_en", "admission").forEach {
            assertTrue(row.text(it).isNotBlank(), "Blank source $it for ${row.text("entity_id")}")
        }
        assertTrue(Regex("[0-9a-f]{64}").matches(row.text("source_hash")))
    }
}

private val expectedDomainCounts = mapOf(
    CatalogDomain.ARMOR to 13,
    CatalogDomain.GEAR to 149,
    CatalogDomain.MAGIC_ITEM to 753,
    CatalogDomain.MONSTER to 331,
    CatalogDomain.RULE_TAXONOMY to 659,
    CatalogDomain.SPELL to 339,
    CatalogDomain.WEAPON to 38,
)
