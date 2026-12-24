package ai.aetherion.catalog

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class MonsterSpeedNullTest {
    @Test
    fun `all absent swim and fly speeds remain null`() = withRealCatalog {
            source,
            catalog,
        ->
        val records = source.projected(catalog)
        assertEquals(268, source.monsters.values.count { it["swim_ft"] == null })
        assertEquals(223, source.monsters.values.count { it["fly_ft"] == null })
        source.monsters.forEach { (id, row) ->
            val facts = requireNotNull(records.getValue(id).facts.monster)
            assertEquals(row.intOrNull("swim_ft"), facts.swim?.value, id.raw)
            assertEquals(row.intOrNull("fly_ft"), facts.fly?.value, id.raw)
        }
        assertTrue(source.monsters.values.any { it["swim_ft"] != null })
        assertTrue(source.monsters.values.any { it["fly_ft"] != null })
    }
}
