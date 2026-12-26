package ai.aetherion.server

import ai.aetherion.catalog.CatalogFilter
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.math.BigDecimal

internal class CatalogSearchJsonTest {
    private val term = """{"field":"domain","code":"domain:weapon"}"""

    @Test
    fun dictionaryAndSearchDefaultsAreExplicit() {
        assertEquals(CatalogSearchRequest(true, null), parse("""{"dictionary":true}"""))
        val request = parse("""{"filter":$term}""")
        assertEquals(CatalogFilter.Term("domain", "domain:weapon"), request.filter)
        assertFalse(request.dictionary)
        assertEquals("RU", request.locale)
        assertFalse(request.includeReferences)
        assertEquals(20, request.limit)
        assertEquals(1, parse("""{"filter":$term,"limit":1}""").limit)
    }

    @Test
    fun composesAllAnyNotAndExactDecimalRanges() {
        val decimal = """{"field":"weight_lb","min":0.123456789012345678901,"max":1.251}"""
        val filter = """{"all":[$term,{"any":[{"field":"base_cost_cp","max":500},{"not":$decimal}]}]}"""
        val request = parse("""{"filter":$filter,"locale":"EN","includeReferences":true,"limit":100}""")
        val range = CatalogFilter.Range("weight_lb", BigDecimal("0.123456789012345678901"), BigDecimal("1.251"))
        assertEquals(
            CatalogFilter.All(
                listOf(
                    CatalogFilter.Term("domain", "domain:weapon"),
                    CatalogFilter.AnyOf(listOf(CatalogFilter.Range("base_cost_cp", max = BigDecimal(500)), CatalogFilter.Not(range))),
                ),
            ),
            request.filter,
        )
        assertEquals("EN", request.locale)
        assertTrue(request.includeReferences)
        assertEquals(100, request.limit)
    }

    @Test
    fun rejectsMalformedDocumentsDuplicateKeysAndUnknownRequestFields() {
        listOf(
            "", " ", "null", "[]", "{}", "{", "{\"dictionary\":true} {}",
            """{"dictionary":true,"dictionary":true}""",
            """{"dictionary":false}""", """{"dictionary":"true"}""",
            """{"dictionary":true,"filter":$term}""", """{"filter":$term,"extra":1}""",
            """{"filter":$term,"locale":"ru"}""", """{"filter":$term,"locale":null}""",
            """{"filter":$term,"includeReferences":"false"}""", """{"filter":$term,"includeReferences":null}""",
            """{"filter":$term,"limit":0}""", """{"filter":$term,"limit":101}""",
            """{"filter":$term,"limit":1.5}""", """{"filter":$term,"limit":2147483648}""",
        ).forEach { invalid -> assertThrows(IllegalArgumentException::class.java, { parse(invalid) }, invalid) }
    }

    @Test
    fun rejectsEmptyMixedOrMistypedFilterNodes() {
        listOf(
            "{}", "null", "[]", """{"all":[]}""", """{"any":[]}""", """{"not":[]}""",
            """{"all":[$term],"any":[$term]}""", """{"all":$term}""", """{"not":{}}""",
            """{"field":"domain","code":""}""", """{"field":" ","code":"domain:weapon"}""",
            """{"field":"domain","code":"domain:weapon","max":1}""", """{"field":"base_cost_cp"}""",
            """{"field":"base_cost_cp","min":null}""", """{"field":"base_cost_cp","max":"500"}""",
            """{"field":"base_cost_cp","min":2,"max":1}""", """{"field":"base_cost_cp","max":1,"extra":true}""",
            """{"field":"domain","code":"domain:weapon","code":"domain:armor"}""",
        ).forEach { invalid -> assertThrows(IllegalArgumentException::class.java, { parse("""{"filter":$invalid}""") }, invalid) }
    }

    @Test
    fun acceptsBoundaryDepthAndNodeCountButRejectsTheNextNode() {
        fun nested(count: Int) = (1..count).fold(term) { child, _ -> """{"not":$child}""" }
        parse("""{"filter":${nested(7)}}""")
        assertThrows(IllegalArgumentException::class.java) { parse("""{"filter":${nested(8)}}""") }
        val accepted = List(63) { term }.joinToString(",")
        parse("""{"filter":{"all":[$accepted]}}""")
        assertThrows(IllegalArgumentException::class.java) { parse("""{"filter":{"all":[$accepted,$term]}}""") }
    }

    @Test
    fun boundsInputBytesBeforeParsingAndAllowsExactBoundary() {
        val valid = """{"filter":$term}"""
        parse(valid.padEnd(16384, ' '))
        assertThrows(IllegalArgumentException::class.java) { parse(valid.padEnd(16385, ' ')) }
        val unicode = """{"filter":{"field":"domain","code":"${"я".repeat(8192)}"}}"""
        assertTrue(unicode.length < 16384)
        assertThrows(IllegalArgumentException::class.java) { parse(unicode) }
    }

    private fun parse(value: String) = CatalogSearchJson.parse(value.byteInputStream())
}
