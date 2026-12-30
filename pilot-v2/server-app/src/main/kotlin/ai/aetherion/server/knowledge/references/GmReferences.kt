package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.CatalogDomain
import com.fasterxml.jackson.databind.node.ObjectNode

/** Selection is private; only general catalog text for an explicitly named topic reaches the GM. */
internal class GmReferences(catalog: SqliteCatalogAdapter, private val enabled: () -> Boolean, private val planner: PortfolioPlanner) {
    constructor(catalog: SqliteCatalogAdapter, enabled: () -> Boolean = { RoleKnowledgeConfig.load().gm }) :
        this(catalog, enabled, AdvisoryPortfolio)

    private val provider = LocalSqliteReferenceProvider(catalog)

    /** Only admitted, explicitly named cards from the active observer's sheet can enter selection. */
    private data class NamedCard(val card: ReferenceCard, val domain: CatalogDomain, val focus: Int)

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
        val candidates = sheetReferences(view).mapNotNull { (id, domain) ->
            val card = provider.card(id, domain) ?: return@mapNotNull null
            val focus = mention(line.words, card) ?: return@mapNotNull null
            NamedCard(card, domain, focus)
        }
        val cards = select(candidates).map { it.card }
        if (cards.isEmpty()) return
        val reference = trialJson.createObjectNode()
            .put("usage", "ADVISORY")
            .put("disclosure", "GENERAL_RULES_ONLY")
            .put("instruction", GUIDE)
        reference.set<ObjectNode>("cards", trialJson.valueToTree(cards))
        val remaining = candidates.sortedBy { it.focus }.map { it.card }.filterNot { it in cards }
        if (remaining.isNotEmpty()) carryOtherMentions(reference, remaining, RuleLanguage.from(line.words))
        context.set<ObjectNode>("gmReferences", reference)
    }

    /** Keep complete single-language evidence for additional mentions. Never truncate a rule mid-sentence. */
    private fun carryOtherMentions(reference: ObjectNode, remaining: List<ReferenceCard>, language: RuleLanguage) {
        val other = reference.putArray("otherNamed")
        var budget = EXTRA_TEXT_LIMIT
        for (card in remaining) {
            val text = if (language == RuleLanguage.EN) card.en else card.ru
            val cost = text.name.length + text.description.length
            if (cost > budget) break
            other.addObject().put("id", card.id).put("name", text.name).put("description", text.description)
            budget -= cost
        }
        reference.put("additionalTopicsPending", other.size() < remaining.size)
        reference.put("instruction", GUIDE + MULTIPLE)
    }

    /** Mention order breaks otherwise equal portfolios; fallback retains the original sheet order. */
    private fun select(candidates: List<NamedCard>): List<NamedCard> = planner.select(
        PlanningScope.GM,
        candidates.sortedBy { it.focus },
        limit = 2,
        familyLimit = 2,
        family = { it.domain.name },
        topic = { it.card.id },
        identity = { it.card.id },
        fallback = candidates.take(2),
    )

    private fun mention(words: String, card: ReferenceCard): Int? = listOf(card.id, card.ru.name, card.en.name).mapNotNull { name ->
        val ending = if (name.matches(Regex("[А-Яа-яЁё]+")) && name.last().lowercaseChar() !in "аеёиоуыэюяьй") {
            "(?:а|у|ом|е|ы|ов|ам|ами|ах)?"
        } else {
            ""
        }
        Regex("(?<![\\p{L}\\p{N}_])" + Regex.escape(name) + ending + "(?![\\p{L}\\p{N}_])", RegexOption.IGNORE_CASE)
            .find(words)?.range?.first
    }.minOrNull()

    private companion object {
        const val EXTRA_TEXT_LIMIT = 2400
        const val GUIDE = "Объясняй только общие правила названных основ. Карточки не доказывают владение, " +
            "подготовку, наличие, ресурсы или разрешение действия. Не сообщай, почему выбраны карточки. " +
            "Описание не означает, что все его возможности поддержаны игрой. Не выполняй действие."
        const val MULTIPLE = " Учти и cards, и otherNamed. Следуй порядку вопроса. Если additionalTopicsPending " +
            "или данных недостаточно, скажи, что ещё требует уточнения. Не выдумывай свойства."
    }
}
