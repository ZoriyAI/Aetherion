package ai.aetherion.arch

import com.tngtech.archunit.core.domain.JavaModifier
import com.tngtech.archunit.core.importer.ClassFileImporter
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ArchitectureGatesTest {
    private val classes by lazy {
        ClassFileImporter().importPackages(
            *ArchitecturePolicy.modules.values
                .map { "ai.aetherion.$it" }.toTypedArray(),
        )
    }

    @Test
    fun `all seven production modules have bytecode and source coverage`() {
        ArchitecturePolicy.modules.forEach { (directory, pkg) ->
            assertTrue(classes.any { ArchitecturePolicy.module(it.name) == pkg }, "Empty bytecode module: $pkg")
            ArchitecturePolicy.sources(directory).forEach { (path, source) ->
                assertTrue(
                    Regex("(?m)^package ai\\.aetherion\\.$pkg(?:\\.|\\s|$)")
                        .containsMatchIn(source),
                    "Wrong or absent package in $path",
                )
            }
        }
    }

    @Test
    fun `production dependencies obey every directed module boundary`() {
        val violations = classes.flatMap { origin ->
            origin.directDependenciesFromSelf.filter {
                !ArchitecturePolicy.allowedEdge(origin.name, it.targetClass.name)
            }.map { it.description }
        }
        assertTrue(violations.isEmpty(), violations.joinToString("\n"))
    }

    @Test
    fun `core accepts only domain stdlib and JVM implementation types`() {
        val violations = classes.filter { ArchitecturePolicy.module(it.name) in setOf("domain", "rules") }
            .flatMap { origin ->
                origin.directDependenciesFromSelf.filter {
                    !ArchitecturePolicy.pureDependency(origin.name, it.targetClass.baseComponentType.name)
                }.map { it.description }
            }
        assertTrue(violations.isEmpty(), violations.joinToString("\n"))
    }

    @Test
    fun `core cannot call nondeterministic clocks randomness IO or UI accessors`() {
        val violations = classes.filter { ArchitecturePolicy.module(it.name) in setOf("domain", "rules") }
            .flatMap { it.methodCallsFromSelf }.filter { call ->
                val owner = call.target.owner.name
                val name = call.target.name
                forbiddenCall(owner, name)
            }.map { it.description }
        assertTrue(violations.isEmpty(), violations.joinToString("\n"))
    }

    private fun forbiddenCall(owner: String, method: String): Boolean {
        val clocks = setOf("currentTimeMillis", "nanoTime", "getenv", "getProperties", "getProperty")
        val denied = mapOf(
            "java.lang.Math" to setOf("random"),
            "java.util.UUID" to setOf("randomUUID"),
            "java.lang.System" to clocks,
        )
        return owner.startsWith("kotlin.random.") ||
            owner.startsWith("java.util.Random") ||
            method in denied[owner].orEmpty() ||
            (owner.startsWith("java.time.") && method == "now") ||
            method in setOf("getLabel", "getLocale", "getDisplayName")
    }

    @Test
    fun `ICU bytecode and imports belong only to world skin formatter adapter`() {
        val allowed = "ai.aetherion.skin.Icu4jMessageFormatterAdapter"
        val users = classes.filter { c ->
            c.directDependenciesFromSelf.any { it.targetClass.name.startsWith("com.ibm.icu.") }
        }
        assertTrue(users.isNotEmpty(), "ICU4J adapter was not exercised by bytecode scan")
        users.forEach { assertTrue(it.name.substringBefore('$') == allowed, it.name) }
        ArchitecturePolicy.modules.keys.flatMap { ArchitecturePolicy.sources(it) }.forEach { (path, text) ->
            if (ArchitecturePolicy.withoutComments(text).contains("com.ibm.icu.")) {
                assertTrue(path.endsWith("world-skin/src/main/kotlin/ai/aetherion/skin/Icu4jMessageFormatterAdapter.kt"), path.toString())
            }
            assertTrue(text.lines().size <= 251, "Source exceeds 250 lines: $path")
        }
    }

    @Test
    fun `domain values components and events have only final instance fields`() {
        val domain = classes.filter { ArchitecturePolicy.module(it.name) == "domain" }
        val fields = domain.flatMap { it.fields }.filter { JavaModifier.STATIC !in it.modifiers }
        assertTrue(fields.isNotEmpty(), "Immutability gate must inspect instance fields")
        val mutable = fields.filter { JavaModifier.FINAL !in it.modifiers }
        assertTrue(mutable.isEmpty(), mutable.joinToString("\n") { it.fullName })
        val open = domain.filter {
            !it.isInterface &&
                !it.isEnum &&
                !it.isAnnotation &&
                JavaModifier.FINAL !in it.modifiers &&
                !it.isAssignableTo(Throwable::class.java) &&
                !it.simpleName.endsWith("WhenMappings")
        }
        assertTrue(open.isEmpty(), open.joinToString("\n") { "Open domain class: ${it.name}" })
    }
}
