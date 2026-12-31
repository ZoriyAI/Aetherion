package ai.aetherion.arch

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ArchitecturePolicyTest {
    @Test
    fun decimalComparisonsArePrivateToAreaOffsets() {
        val owner = "ai.aetherion.rules.AreaOffset"
        val decimal = "java.math.BigDecimal"
        assertTrue(ArchitecturePolicy.pureDependency(owner, decimal))
        assertFalse(ArchitecturePolicy.pureType(decimal))
        assertFalse(ArchitecturePolicy.pureDependency("ai.aetherion.rules.Placement", decimal))
        assertFalse(ArchitecturePolicy.pureDependency("ai.aetherion.domain.AreaOffset", decimal))
        assertFalse(ArchitecturePolicy.pureDependency(owner, "java.math.MathContext"))
    }

    @Test
    fun `negative module probes reject backwards dependencies and direct SDK types`() {
        listOf("skin", "server", "catalog", "observer", "ai").forEach { forbidden ->
            assertFalse(ArchitecturePolicy.allowedEdge("ai.aetherion.rules.Engine", "ai.aetherion.$forbidden.Type"))
        }
        assertFalse(ArchitecturePolicy.allowedEdge("ai.aetherion.domain.Model", "ai.aetherion.rules.Rule"))
        assertFalse(ArchitecturePolicy.allowedEdge("ai.aetherion.ai.Director", "ai.aetherion.rules.CombatEngine"))
        assertTrue(ArchitecturePolicy.allowedEdge("ai.aetherion.ai.Director", "ai.aetherion.rules.AiRecipeValidator"))
        listOf(
            "java.sql.ResultSet",
            "com.ibm.icu.text.MessageFormat",
            "com.fasterxml.jackson.databind.ObjectMapper",
            "java.util.Locale",
            "io.ktor.websocket.Frame",
            "kotlinx.serialization.json.JsonElement",
            "org.sqlite.SQLiteConnection",
            "okhttp3.Response",
            "java.security.MessageDigest",
        ).forEach {
            assertFalse(ArchitecturePolicy.pureType(it), "SDK probe accepted: $it")
        }
        assertTrue(ArchitecturePolicy.pureType("java.util.List"), "Kotlin List erases to java.util.List")
    }

    @Test
    fun `negative source probes expose restrictions erased by the Kotlin compiler`() {
        mapOf(
            "data class Broken(val label: String)" to "presentation property",
            "fun bad() = action.label" to "presentation access",
            "val language = \"ru-RU\"" to "localization literal",
            "data class Broken(val values: MutableList<Int>)" to "mutable collection property",
            "data class Broken(val weaponId: String)" to "primitive identifier",
            "fun bad(actorId: Long) = actorId" to "primitive identifier",
        ).forEach { (source, expected) ->
            assertTrue(expected in ArchitecturePolicy.sourceViolations(source), "Probe missed: $source")
        }
        assertTrue(
            ArchitecturePolicy.sourceViolations(
                "// GENERATED\n// val label: String\ndata class Good(val weaponId: WeaponId, val values: List<Int>)",
            ).isEmpty(),
        )
        assertTrue(
            ArchitecturePolicy.sourceViolations(
                "// GENERATED\ndata class Broken(val label: String)",
            ).isNotEmpty(),
            "Generated marker cannot bypass semantic gates",
        )
    }
}
