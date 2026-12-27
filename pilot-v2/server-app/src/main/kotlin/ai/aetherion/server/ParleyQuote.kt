package ai.aetherion.server

/** Presentation only. A repeated first-person phrase must not transfer a hero's promise to a resident. */
internal object ParleyQuote {
    private val word = Regex("""[\p{L}\p{M}]+""")
    private val subjects = setOf("я", "мы", "i", "we")
    private val connectors = setOf("не", "not", "will", "can", "ll", "shall", "могу", "можем", "сам", "сама", "сами")

    fun attributable(declaration: String, reply: String): Boolean {
        val tokens = words(declaration)
        val response = words(reply).toSet()
        return tokens.indices.none { i ->
            if (tokens[i] !in subjects) return@none false
            val predicate = tokens.asSequence().drop(i + 1).dropWhile { it in connectors }.firstOrNull()
            predicate != null && predicate.length >= 3 && predicate in response
        }
    }

    private fun words(text: String) =
        word.findAll(SceneResidents.normalizeName(text).lowercase().replace('ё', 'е')).map { it.value }.toList()
}
