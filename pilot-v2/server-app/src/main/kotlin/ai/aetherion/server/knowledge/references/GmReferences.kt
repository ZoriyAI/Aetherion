package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import com.fasterxml.jackson.databind.node.ObjectNode

/** Selection is private; only general catalog text for an explicitly named topic reaches the GM. */
internal class GmReferences(catalog: SqliteCatalogAdapter, private val enabled: () -> Boolean = { RoleKnowledgeConfig.load().gm }) {
    private val provider = LocalSqliteReferenceProvider(catalog)

    fun exact(line: HeroLine): Narration? {
        if (line.kind != MoveKind.QUESTION || line.thread != null || !enabled()) return null
        return ExactRule.answer(line.words)
    }

    fun forQuestion(context: ObjectNode, line: HeroLine, projection: () -> Map<String, Any?>) {
        try {
            if (enabled()) includeCards(context, projection(), line)
        } catch (_: Exception) {
            System.err.println("GM_REFERENCE status=DISABLED reason=LOOKUP_FAILED")
        }
    }

    fun attach(context: ObjectNode, view: Map<String, Any?>, line: HeroLine) {
        forQuestion(context, line) { view }
    }

    private fun includeCards(context: ObjectNode, view: Map<String, Any?>, line: HeroLine) {
        if (line.kind != MoveKind.QUESTION ||
            view["phase"] != CampaignPhase.PLAY ||
            view["seat"] != line.seat ||
            view["sheet"] == null
        ) {
            return
        }
        val cards = sheetReferences(view).mapNotNull { (id, domain) -> provider.card(id, domain) }
            .filter { named(line.words, it) }.take(2)
        if (cards.isEmpty()) return
        context.set<ObjectNode>(
            "gmReferences",
            trialJson.valueToTree(
                mapOf(
                    "usage" to "ADVISORY",
                    "disclosure" to "GENERAL_RULES_ONLY",
                    "instruction" to "Объясняй только общие правила названных основ. Карточки не доказывают владение, " +
                        "подготовку, наличие, ресурсы или разрешение действия. Не сообщай, почему выбраны карточки. " +
                        "Описание не означает, что все его возможности поддержаны игрой. Не выполняй действие.",
                    "cards" to cards,
                ),
            ),
        )
    }

    private fun named(words: String, card: ReferenceCard): Boolean = listOf(card.id, card.ru.name, card.en.name).any { name ->
        val ending = if (name.matches(Regex("[А-Яа-яЁё]+")) && name.last().lowercaseChar() !in "аеёиоуыэюяьй") {
            "(?:а|у|ом|е|ы|ов|ам|ами|ах)?"
        } else {
            ""
        }
        Regex("(?<![\\p{L}\\p{N}_])" + Regex.escape(name) + ending + "(?![\\p{L}\\p{N}_])", RegexOption.IGNORE_CASE)
            .containsMatchIn(words)
    }
}
