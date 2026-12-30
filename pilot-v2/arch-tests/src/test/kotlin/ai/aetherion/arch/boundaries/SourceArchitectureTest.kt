package ai.aetherion.arch

import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class SourceArchitectureTest {
    @Test
    fun `Kotlin source preserves typed IDs and read only collections after JVM erasure`() {
        val source = listOf("core-domain", "core-rules", "observer-projection").flatMap { ArchitecturePolicy.sources(it) }
        val violations = source.flatMap { (path, text) ->
            ArchitecturePolicy.sourceViolations(text).map { "$path: $it" }
        }
        assertTrue(violations.isEmpty(), violations.joinToString("\n"))
        val domain = ArchitecturePolicy.sources("core-domain").joinToString("\n") {
            ArchitecturePolicy.withoutComments(it.second)
        }
        listOf("EntityId", "BlueprintId", "ActorId", "CampaignId", "WeaponId", "SpellId", "TurnId")
            .forEach { id ->
                assertTrue(
                    Regex("@JvmInline\\s+(?:public\\s+)?value\\s+class\\s+$id\\b")
                        .containsMatchIn(domain),
                    "$id must be a @JvmInline value class",
                )
            }
    }

    @Test
    fun `core source imports cannot hide unused SDK or localization dependencies`() {
        val violations = listOf("core-domain", "core-rules").flatMap { directory ->
            ArchitecturePolicy.sources(directory).flatMap { (path, source) ->
                Regex("(?m)^\\s*import\\s+([\\w.*]+)")
                    .findAll(ArchitecturePolicy.withoutComments(source)).map { it.groupValues[1] }
                    .filter { imported ->
                        val type = imported.removeSuffix(".*")
                        val local = type.startsWith("ai.aetherion.domain.") ||
                            type == "ai.aetherion.domain" ||
                            (
                                directory == "core-rules" &&
                                    (type.startsWith("ai.aetherion.rules.") || type == "ai.aetherion.rules")
                                )
                        !local && !type.startsWith("kotlin.") && !type.startsWith("java.lang.")
                    }.map { "$path imports $it" }.toList()
            }
        }
        assertTrue(violations.isEmpty(), violations.joinToString("\n"))
    }
}
