package ai.aetherion.catalog

import ai.aetherion.domain.WeaponProperty
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.databind.node.ObjectNode
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class WeaponPropertiesContractTest {
    private val reader = ReviewedWeaponReader()
    private val mapper = ObjectMapper()

    private fun input(): ObjectNode = mapper.readTree(
        """{"category":"martial_melee","damageDice":"1d8","damageType":"bludgeoning","mastery":"sap"}""",
    ) as ObjectNode

    @Test
    fun `missing and null mean no properties and a known property remains typed`() {
        assertTrue(reader.mechanics(input()).properties.isEmpty())
        assertTrue(reader.mechanics(input().putNull("properties")).properties.isEmpty())
        assertTrue(reader.mechanics(input().apply { putArray("properties") }).properties.isEmpty())
        val typed = reader.mechanics(input().apply { putArray("properties").add("two-handed") })
        assertEquals(setOf(WeaponProperty.TWO_HANDED), typed.properties)
        assertEquals(2, typed.handsRequired.value)
    }

    @Test
    fun `wrong types unknown identifiers and repeated properties fail closed`() {
        val invalid = listOf(
            "true", "42", "{}", "\"light\"", """["unknown"]""", """["light",null]""",
            """["finesse","finesse"]""", """["light","bad-tag"]""", "[{}]", "[1]", "[[]]",
        )
        invalid.forEach { raw ->
            val broken = input().apply { set<ObjectNode>("properties", mapper.readTree(raw)) }
            assertThrows(IllegalArgumentException::class.java, { reader.mechanics(broken) }, raw)
        }
    }

    @Test
    fun `mandatory fields must not be replaced by a null default`() {
        for (field in listOf("damageDice", "damageType", "mastery", "category")) {
            val missing = input().apply { remove(field) }
            assertThrows(IllegalArgumentException::class.java) { reader.mechanics(missing) }
            assertThrows(IllegalArgumentException::class.java) { reader.mechanics(input().putNull(field)) }
        }
        assertThrows(IllegalArgumentException::class.java) { reader.mechanics(input().put("damageType", "other")) }
        for (bad in listOf("0", "1d0", "2d9", "1d8+4", "", "1d1")) {
            assertThrows(IllegalArgumentException::class.java) { reader.mechanics(input().put("damageDice", bad)) }
        }
    }
}
