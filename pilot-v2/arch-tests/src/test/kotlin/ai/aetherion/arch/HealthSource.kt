package ai.aetherion.arch

/**
 * Small source reader for the HP ownership fence; it retains offsets and balanced call arguments.
 * This is deliberately not a Kotlin type checker. Bytecode checks supplement constructor identity;
 * reflection and code hidden inside string templates remain outside this lexical policy.
 */
internal class HealthSource(source: String) {
    data class Token(val text: String, val offset: Int)
    val tokens: List<Token> = healthTokens(source)
    private val pairs = balancedPairs(tokens)
    private val functions = tokens.indices.filter { tokens[it].text == "fun" }.mapNotNull(::function)

    fun owner(index: Int): String? = functions.filter { index in it.range }.minByOrNull { it.range.count() }?.name

    fun enclosingCall(index: Int): String? = pairs.entries.filter { (start, end) ->
        tokens[start].text == "(" && index in start + 1 until end
    }.maxByOrNull { it.key }?.key?.let { tokens.getOrNull(it - 1)?.text }

    fun call(index: Int): List<List<Token>>? {
        if (tokens.getOrNull(index + 1)?.text != "(") return null
        val end = pairs[index + 1] ?: return null
        return arguments(index + 2, end)
    }

    /** Only explicitly typed vitality receivers are inferred; unrelated data-class copies are outside this fence. */
    fun vitalityReceiver(index: Int): Boolean {
        val receiver = tokens.getOrNull(index - 2)?.text ?: return false
        val types = setOf("ActorRuntimeState", "Combatant", "HealthResolution")
        return (0 until index - 2).any { at ->
            tokens[at].text == receiver &&
                tokens.getOrNull(at + 1)?.text in setOf(":", "=") &&
                tokens.getOrNull(at + 2)?.text in types
        }
    }

    /** A named argument ends only at a sibling comma or its enclosing delimiter, not at a newline. */
    fun expression(index: Int): String = arguments(index, tokens.size).firstOrNull().orEmpty().code()

    private fun arguments(start: Int, end: Int): List<List<Token>> {
        val result = mutableListOf<List<Token>>()
        var beginning = start
        var cursor = start
        while (cursor < end) {
            when (tokens[cursor].text) {
                "(", "[", "{" -> cursor = pairs[cursor] ?: return emptyList()
                ")", "]", "}" -> break
                "," -> {
                    result += tokens.subList(beginning, cursor)
                    beginning = cursor + 1
                }
            }
            cursor++
        }
        if (beginning < cursor) result += tokens.subList(beginning, cursor)
        return result
    }

    private fun function(index: Int): HealthFunction? {
        val open = (index + 1 until tokens.size).firstOrNull { tokens[it].text in setOf("(", "{", "=") } ?: return null
        if (tokens[open].text != "(") return null
        val parameters = pairs[open] ?: return null
        val body = (parameters + 1 until tokens.size).firstOrNull { tokens[it].text in setOf("=", "{", "fun") } ?: return null
        if (tokens[body].text == "fun") return null
        val end = if (tokens[body].text == "{") pairs[body] else expressionEnd(body + 1)
        return HealthFunction(tokens[open - 1].text, body..(end ?: return null))
    }

    private fun expressionEnd(start: Int): Int {
        var cursor = start
        while (cursor < tokens.size) {
            when (tokens[cursor].text) {
                "(", "[", "{" -> cursor = pairs[cursor] ?: return cursor
                "}", ";", "fun", "val", "var", "class", "object", "init", "companion" -> return cursor - 1
            }
            cursor++
        }
        return tokens.lastIndex
    }
}

private data class HealthFunction(val name: String, val range: IntRange)

internal fun List<HealthSource.Token>.code(): String = filterIndexed { index, token ->
    token.text != "," || getOrNull(index + 1)?.text !in setOf(")", "]", "}")
}.joinToString("") { it.text }

private fun balancedPairs(tokens: List<HealthSource.Token>): Map<Int, Int> {
    val stack = ArrayDeque<Int>()
    val result = mutableMapOf<Int, Int>()
    for (index in tokens.indices) {
        if (tokens[index].text in setOf(")", "]", "}") && stack.isNotEmpty()) {
            result[stack.removeLast()] = index
            continue
        }
        when (tokens[index].text) {
            "(", "[", "{" -> stack.addLast(index)
        }
    }
    return result
}

/** Nested block comments and escaped/raw literals are single lexical regions, preserving real call identity. */
private fun healthTokens(source: String): List<HealthSource.Token> {
    val result = mutableListOf<HealthSource.Token>()
    val word = Regex("[A-Za-z_][A-Za-z_0-9]*|[0-9]+|`[^`]+`|==|!=|<=|>=|\\+=|-=|\\*=|/=|%=|\\+\\+|--|->|::|\\?\\.")
    var cursor = 0
    while (cursor < source.length) {
        when {
            source[cursor].isWhitespace() -> cursor++
            source.startsWith("//", cursor) -> cursor = source.indexOf('\n', cursor).takeIf { it >= 0 } ?: source.length
            source.startsWith("/*", cursor) -> cursor = commentEnd(source, cursor)
            source[cursor] in setOf('"', '\'') -> {
                val end = literalEnd(source, cursor)
                result += HealthSource.Token(source.substring(cursor, end), cursor)
                cursor = end
            }
            else -> {
                val text = tokenAt(source, cursor, word)
                result += HealthSource.Token(text.removeSurrounding("`"), cursor)
                cursor += text.length
            }
        }
    }
    return result
}

private fun tokenAt(source: String, cursor: Int, word: Regex): String =
    word.find(source, cursor)?.takeIf { it.range.first == cursor }?.value ?: source[cursor].toString()

private fun commentEnd(source: String, start: Int): Int {
    var depth = 1
    var cursor = start + 2
    while (cursor < source.length && depth > 0) {
        when {
            source.startsWith("/*", cursor) -> {
                depth++
                cursor += 2
            }
            source.startsWith("*/", cursor) -> {
                depth--
                cursor += 2
            }
            else -> cursor++
        }
    }
    return cursor
}

private fun literalEnd(source: String, start: Int): Int {
    if (source.startsWith("\"\"\"", start)) {
        return source.indexOf("\"\"\"", start + 3).takeIf { it >= 0 }?.plus(3) ?: source.length
    }
    var cursor = start + 1
    while (cursor < source.length) {
        if (source[cursor] == source[start]) return cursor + 1
        cursor += if (source[cursor] == '\\') 2 else 1
    }
    return source.length
}
