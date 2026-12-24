package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.Feet
import ai.aetherion.domain.MovementChoice
import ai.aetherion.domain.Sha256
import ai.aetherion.domain.SpellRange
import ai.aetherion.domain.SpellRangeParser
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path
import java.sql.DriverManager
import java.sql.ResultSet

class SpellRangeContractTest {
    private val dbPath = Path.of(System.getProperty("aetherion.root"), "data/catalog-v2.sqlite")
    private val expectedHash = Sha256("69e104f9f8264f0a986e0ac8a66eccc3c8765649ab70c48667eead4974f6c30b")

    @Test
    fun `all 339 SRD spells parse into typed SpellRange with exact category counts`() {
        val ids = querySpellIds()
        assertEquals(339, ids.size)
        val counts = SqliteCatalogAdapter(dbPath, expectedHash).use { catalog ->
            ids.map { id ->
                val record = requireNotNull(catalog.findRecord(BlueprintId(id)))
                assertEquals(CatalogDomain.SPELL, record.domain)
                requireNotNull(record.facts.spell?.parsedRange())
            }.groupingBy { it::class }.eachCount()
        }
        assertEquals(193, counts[SpellRange.DistanceFeet::class])
        assertEquals(5, counts[SpellRange.DistanceMiles::class])
        assertEquals(72, counts[SpellRange.Self::class])
        assertEquals(66, counts[SpellRange.Touch::class])
        assertEquals(1, counts[SpellRange.Sight::class])
        assertEquals(1, counts[SpellRange.Special::class])
        assertEquals(1, counts[SpellRange.Unlimited::class])
    }

    @Test
    fun `key SRD spells preserve exact numeric and categorical ranges without synthetic numbers`() {
        SqliteCatalogAdapter(dbPath, expectedHash).use { catalog ->
            assertEquals(SpellRange.DistanceFeet(Feet(150)), rangeOf(catalog, "spell:fireball"))
            assertEquals(SpellRange.Self, rangeOf(catalog, "spell:lightning-bolt"))
            assertEquals(SpellRange.Self, rangeOf(catalog, "spell:control-weather"))
            assertEquals(SpellRange.DistanceMiles(1), rangeOf(catalog, "spell:meteor-swarm"))
            assertEquals(SpellRange.Special, rangeOf(catalog, "spell:dream"))
            assertEquals(SpellRange.Unlimited, rangeOf(catalog, "spell:sending"))
        }
    }

    @Test
    fun `negative invalid spell range strings are rejected`() {
        for (bad in listOf("", "   ", "0 feet", "-10 feet", "Infinity", "10 parsecs", "Self (30-foot cone)")) {
            assertThrows(IllegalArgumentException::class.java) { SpellRangeParser.parse(bad) }
        }
    }

    @Test
    fun `hover and non-hover flying monsters match SRD 5_2_1 stat blocks`() {
        SqliteCatalogAdapter(dbPath, expectedHash).use { catalog ->
            assertTrue(catalog.findRecord(BlueprintId("monster:air-elemental"))?.facts?.monster?.hover == true)
            assertTrue(catalog.findRecord(BlueprintId("monster:ghost"))?.facts?.monster?.hover == true)
            assertTrue(catalog.findRecord(BlueprintId("monster:wraith"))?.facts?.monster?.hover == true)
            assertFalse(catalog.findRecord(BlueprintId("monster:giant-fly"))?.facts?.monster?.hover != false)
            val swarm = catalog.findRecord(BlueprintId("monster:swarm-of-insects"))?.facts?.monster
            assertEquals(MovementChoice.CLIMB_OR_FLY, swarm?.movementChoice)
            val centipede = catalog.findRecord(BlueprintId("monster:giant-centipede"))?.facts?.monster
            assertEquals(30, centipede?.climb?.value)
            assertNull(centipede?.hover)
        }
    }

    private fun rangeOf(catalog: SqliteCatalogAdapter, id: String): SpellRange? =
        catalog.findRecord(BlueprintId(id))?.facts?.spell?.parsedRange()

    private fun querySpellIds(): List<String> = DriverManager.getConnection("jdbc:sqlite:$dbPath").use { conn ->
        conn.createStatement().use { st -> collectStrings(st.executeQuery("SELECT entity_id FROM mech_spells ORDER BY entity_id")) }
    }

    private fun collectStrings(rs: ResultSet): List<String> = rs.use {
        buildList {
            while (it.next()) add(it.getString(1))
        }
    }
}
