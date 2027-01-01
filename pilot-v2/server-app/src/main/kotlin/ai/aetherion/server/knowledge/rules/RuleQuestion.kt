package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import com.fasterxml.jackson.databind.node.ObjectNode

/** General explanations only. Even a malformed response cannot become NEWS, a receipt or a command. */
internal class RuleQuestion(private val catalog: SqliteCatalogAdapter) {
    fun resolve(scene: ObjectNode, model: (String) -> String): String? {
        val current = scene.path("current")
        if (current.path("kind").asText() != "QUESTION" || !explanation.matches(current.path("words").asText().trim())) return null
        val language = RuleLanguage.from(scene)
        val answers = articles(scene, language)
        if (answers.isEmpty()) return null
        if (answers.keys.any { it in monkTopics } && !monkExplanation.matches(current.path("words").asText().trim())) return null
        val query = scene.deepCopy().retain("current", "rulesReference", "gmReferences", "toolObservation")
        query.set<ObjectNode>("articleKeys", trialJson.valueToTree(answers.keys + "CLARIFY"))
        val raw = model(query.toString())
        return modelOutput {
            val choice = decodeStory(raw, SceneOffer::class.java)
            require(choice.kind == "ANSWER" && choice.development.isEmpty())
            val reply = if (choice.reply == "CLARIFY") clarification(answers, language) else answers[choice.reply]
            trialJson.writeValueAsString(choice.copy(reply = requireNotNull(reply)))
        }
    }

    /** A conditional lead is safe only for one offered article; CLARIFY never selects among several subjects. */
    private fun clarification(answers: Map<String, String>, language: RuleLanguage): String {
        val article = answers.values.singleOrNull()
        val prompt = when (language) {
            RuleLanguage.RU -> "Уточните, какое правило или свойство вы хотите разобрать."
            RuleLanguage.EN -> "Please clarify which rule or property you want explained."
        }
        if (article == null || article.length > 480) return prompt
        val lead = when (language) {
            RuleLanguage.RU -> "Возможно, вы имели в виду это правило."
            RuleLanguage.EN -> "You may mean this rule."
        }
        return "$lead $article $prompt"
    }

    /** Both reference groups offer identities, never prose or permission; the GM still selects one article. */
    private fun articles(scene: ObjectNode, language: RuleLanguage): Map<String, String> = buildMap {
        for (group in listOf("cards", "otherNamed")) {
            for (card in scene.path("gmReferences").path(group)) {
                val key = card.path("id").asText()
                catalogAnswer(key, language)?.let { put(key, it) }
            }
        }
        val rules = scene.path("rulesReference")
        for (card in rules.path("cards").take(rules.path("matched").asInt())) {
            val key = card.path("id").asText()
            put(key, article(key, language))
        }
    }

    private fun catalogAnswer(key: String, language: RuleLanguage): String? {
        val id = BlueprintId(key)
        val record = catalog.findRecord(id) ?: return null
        if (record.admission != CatalogAdmission.ACCEPTED || record.domain !in setOf(CatalogDomain.SPELL, CatalogDomain.WEAPON)) return null
        val text = language.reference(catalog.localizedText(id, language.name))
        val mastery = record.facts.equipment?.weapon?.mastery?.name?.let { id ->
            DirectorRules.rule(id, language)?.plus(scope(id, language))
        }
        val extra = when {
            mastery == null -> ""
            language == RuleLanguage.EN -> " An ordinary attack does not require mastery. $mastery"
            else -> " Обычная атака не требует мастерства. $mastery"
        }
        val reply = text.name + ". " + text.description + extra
        return reply.takeIf { it.length <= 600 && monetaryTerms(it).isEmpty() }
    }

    companion object {
        fun article(key: String, language: RuleLanguage): String {
            val card = DirectorRules.article(key, language)
            val source = when (language) {
                RuleLanguage.RU -> "Справочник правил 5.2.1, с. "
                RuleLanguage.EN -> "SRD 5.2.1, p. "
            }
            return card.getValue("rule") + " (" + source + card.getValue("section") + ")" + scope(key, language)
        }

        private fun scope(key: String, language: RuleLanguage): String = scopes[key]?.get(language).orEmpty()

        private val scopes = mapOf(
            "MARTIAL_ARTS" to mapOf(
                RuleLanguage.RU to
                    " На уровнях 1–2 в игре доступен удар с уроном. Захват и толчок пока недоступны. Вопросы не расходуют действия.",
                RuleLanguage.EN to
                    " At levels 1–2 you can strike for damage. Grapple and Shove are not yet available. Asking costs no action.",
            ),
            "FLURRY_BLOWS" to mapOf(
                RuleLanguage.RU to
                    " В этой игре можно сменить цель второго удара. Ударьте до перемещения, другого действия или конца хода.",
                RuleLanguage.EN to
                    " Here you can switch targets for the second strike. Strike before moving, acting again or ending your turn.",
            ),
            "TOPPLE" to mapOf(
                RuleLanguage.EN to " Pilot group combat currently supports Topple only against a Commoner without active Concentration.",
                RuleLanguage.RU to " В групповом бою пока можно опрокинуть только обывателя без активной концентрации.",
            ),
        )
        private val monkTopics = setOf("MARTIAL_ARTS", "MONK_WEAPONS", "MARTIAL_DIE", "FLURRY_BLOWS")
        private const val MONK_NAME =
            "(?:боевые искусства|оружие монаха|монашеское оружие|кость боевых искусств|ловкие атаки|шквал ударов|" +
                "martial arts(?: die)?|monk weapons?|dexterous attacks|flurry of blows)"
        private val monkExplanation = Regex(
            "(?iuU)(?:(?:как работа(?:ет|ют)|что означает|объясни правило)\\s+$MONK_NAME|" +
                "how (?:does|do)\\s+$MONK_NAME\\s+work|explain the rule\\s+$MONK_NAME)\\??",
        )
        private val explanation = Regex(
            "(?iuU)(?:как работа(?:ет|ют)|что означает|объясни правило|how (?:does|do)|explain the rule)\\s+[^?!,;]{1,105}\\??",
        )
    }
}
