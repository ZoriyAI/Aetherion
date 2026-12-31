package ai.aetherion.arch

import java.nio.file.Files
import java.nio.file.Path

/** Bytecode includes erased Kotlin collections and compiler generated lambda classes. */
internal object ArchitecturePolicy {
    val modules = linkedMapOf(
        "core-domain" to "domain",
        "core-rules" to "rules",
        "catalog-store" to "catalog",
        "observer-projection" to "observer",
        "world-skin" to "skin",
        "ai-director" to "ai",
        "server-app" to "server",
    )
    private val edges = mapOf(
        "domain" to setOf("domain"),
        "rules" to setOf("rules", "domain"),
        "catalog" to setOf("catalog", "domain"),
        "observer" to setOf("observer", "domain"),
        "skin" to setOf("skin", "domain", "observer"),
        "ai" to setOf("ai", "domain", "rules", "observer"),
        "server" to modules.values.toSet(),
    )
    private val collectionTypes = setOf(
        "Collection", "List", "Set", "Map", "Map\$Entry", "Iterator", "ListIterator",
        "Iterable", "Comparator", "RandomAccess", "ArrayList", "HashSet", "LinkedHashMap", "LinkedHashSet",
    )

    fun module(name: String): String? = name.removePrefix("ai.aetherion.")
        .substringBefore('.').takeIf { name.startsWith("ai.aetherion.") && it in modules.values }

    fun allowedEdge(origin: String, target: String): Boolean {
        val from = module(origin) ?: return false
        if (!target.startsWith("ai.aetherion.")) return true
        val to = module(target) ?: return false
        if (to !in edges.getValue(from)) return false
        return from != "ai" ||
            to != "rules" ||
            target.substringAfter("ai.aetherion.rules.")
                .substringBefore('$') in setOf("AiRecipeValidator", "RecipeValidationResult")
    }

    fun standardType(name: String): Boolean = name in setOf(
        "void", "boolean", "byte", "short", "int", "long", "float", "double", "char",
    ) ||
        name.startsWith("kotlin.") ||
        name.startsWith("java.lang.") ||
        name in setOf("org.jetbrains.annotations.NotNull", "org.jetbrains.annotations.Nullable") ||
        (name.startsWith("java.util.") && name.removePrefix("java.util.") in collectionTypes) ||
        name.startsWith("java.lang.invoke.")

    fun pureType(name: String): Boolean = standardType(name) || module(name) in setOf("domain", "rules")

    /** ADR 0153 keeps the JDK decimal representation private to area comparisons. */
    fun pureDependency(owner: String, target: String): Boolean =
        pureType(target) || (owner == "ai.aetherion.rules.AreaOffset" && target == "java.math.BigDecimal")

    fun sources(module: String): List<Pair<Path, String>> {
        val root = Path.of(
            requireNotNull(System.getProperty("aetherion.root")) {
                "Set -Daetherion.root to the pilot-v2 root; never infer it from cwd"
            },
        ).toAbsolutePath().normalize()
        val directory = root.resolve("$module/src/main/kotlin")
        check(Files.isDirectory(directory)) { "Missing source scope: $directory" }
        return Files.walk(directory).use { paths ->
            paths.filter { Files.isRegularFile(it) && it.toString().endsWith(".kt") }
                .map { it to Files.readString(it) }.toList()
        }.also { check(it.isNotEmpty()) { "Empty source scope: $directory" } }
    }

    /** Mask comments without interpreting comment markers inside quoted Kotlin strings. */
    fun withoutComments(source: String): String {
        val token = Regex("\"\"\"[\\s\\S]*?\"\"\"|\"(?:\\\\.|[^\"\\\\])*\"|'(?:\\\\.|[^'\\\\])*'|//[^\\n]*|/\\*[\\s\\S]*?\\*/")
        return token.replace(source) { match ->
            if (match.value.startsWith("//") || match.value.startsWith("/*")) {
                match.value.map { if (it == '\n') '\n' else ' ' }.joinToString("")
            } else {
                match.value
            }
        }
    }

    fun sourceViolations(source: String): Set<String> {
        val text = withoutComments(source)
        val failures = linkedSetOf<String>()
        if (Regex(
                "\\b(?:val|var)\\s+(?:label|locale|displayName|name|nameRu|nameEn|description|descriptionRu|descriptionEn|modelGlb)\\b",
            ).containsMatchIn(text)
        ) {
            failures += "presentation property"
        }
        if (Regex("\\.(?:label|locale)\\b").containsMatchIn(text)) failures += "presentation access"
        if (Regex("[\"'](?:ru-RU|en-US|ru_RU|en_US)[\"']").containsMatchIn(text)) failures += "localization literal"
        if (Regex("\\b(?:val|var)\\s+\\w+\\s*:[^\\n=]*\\bMutable(?:List|Map|Set|Collection)\\b").containsMatchIn(text)) {
            failures += "mutable collection property"
        }
        if (Regex("\\b(?:id|\\w+Id|\\w+Ids)\\s*:\\s*(?:(?:List|Set)<\\s*)?(?:String|Int|Long)\\b")
                .containsMatchIn(text)
        ) {
            failures += "primitive identifier"
        }
        return failures
    }
}
