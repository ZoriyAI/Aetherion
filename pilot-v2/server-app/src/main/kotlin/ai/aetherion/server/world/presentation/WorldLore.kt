package ai.aetherion.server

import com.fasterxml.jackson.databind.JsonNode

/** Group-selected cultural inspiration, never mechanical or historical authority. */
@JvmRecord
internal data class WorldLore(val title: String, val hook: String, val sourceTitle: String, val pageId: Int) {
    init {
        title.loreLine(36)
        hook.loreLine(180)
        sourceTitle.loreLine(85)
        require(pageId > 0)
    }
}

private val loreUrl = Regex(
    "(?i)(?:[a-z][a-z0-9+.-]*://|www\\.|(?:https?|ftp|mailto|javascript|data):|" +
        "(?<![\\p{L}\\p{N}_])[\\p{L}\\p{N}-]+\\.(?:org|com|net|ru|io|wiki)(?![\\p{L}\\p{N}_]))",
)

internal fun String.loreLine(limit: Int) {
    publicLine(limit)
    require(any { it.isLetter() })
    require(none { it in "<>[]{}\\`" || it.category in setOf(CharCategory.LINE_SEPARATOR, CharCategory.PARAGRAPH_SEPARATOR) })
    require(!loreUrl.containsMatchIn(this))
}

internal fun readWorldLore(node: JsonNode): Map<ClassBasis, WorldLore> {
    require(node.isObject && node.size() in 1..ClassBasis.entries.size)
    return node.fields().asSequence().associate { (key, value) ->
        val basis = ClassBasis.valueOf(key)
        value.fieldsExactly("title", "hook", "sourceTitle", "pageId")
        val pageId = value.path("pageId")
        require(pageId.isIntegralNumber && pageId.canConvertToInt())
        basis to WorldLore(value.text("title"), value.text("hook"), value.text("sourceTitle"), pageId.intValue())
    }
}
