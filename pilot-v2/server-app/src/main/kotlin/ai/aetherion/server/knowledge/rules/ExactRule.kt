package ai.aetherion.server

import java.text.Normalizer

/** Whole titles identify public articles. Retrieval stems are deliberately never used here. */
internal object ExactRule {
    private val whitespace = Regex("""(?U)\s+""")
    private val request = Regex(
        """(?:(?:как работа(?:ет|ют)|что означает|объясни правило|explain the rule) (.+?)|how (?:does|do) (.+?) work)\??""",
    )

    private fun normalize(text: String): String =
        whitespace.replace(Normalizer.normalize(text, Normalizer.Form.NFC).trim().lowercase().replace('ё', 'е'), " ")

    private val titles: Map<String, String> by lazy {
        val file = requireNotNull(javaClass.getResourceAsStream("/knowledge/srd-5.2.1-names.tsv"))
        val aliases = mutableMapOf<String, String>()
        val ids = file.bufferedReader().useLines { lines ->
            lines.map { row ->
                val fields = row.split('\t')
                require(fields.size == 3)
                val id = fields.first()
                for (column in fields.drop(1)) {
                    for (name in column.split('|')) {
                        val key = normalize(name)
                        require(key.isNotEmpty() && aliases.put(key, id) == null)
                    }
                }
                id
            }.toList()
        }
        require(ids == DirectorRules.index())
        aliases
    }

    fun answer(words: String): Narration? {
        val normalized = normalize(words)
        val match = request.matchEntire(normalized) ?: return null
        val name = match.groupValues[1].ifEmpty { match.groupValues[2] }
        val id = titles[name] ?: return null
        return Narration(NarrationKind.ANSWER, RuleQuestion.article(id, RuleLanguage.from(normalized)), "")
    }

    // Old saves carry the original reply, with no article key. Match the entire edition-specific text.
    private val translations: Map<String, Map<String, String>> by lazy {
        buildMap {
            for (id in DirectorRules.index()) {
                val pair = RuleLanguage.entries.associate { it.name to RuleQuestion.article(id, it) }
                for (reply in pair.values) require(put(reply, pair) == null)
            }
        }
    }

    fun translation(answer: Narration?): Map<String, String>? {
        if (answer?.kind != NarrationKind.ANSWER || answer.development.isNotEmpty()) return null
        return translations[answer.reply]
    }
}
