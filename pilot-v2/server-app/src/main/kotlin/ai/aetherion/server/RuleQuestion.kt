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

    private fun clarification(answers: Map<String, String>, language: RuleLanguage): String {
        val article = answers.values.singleOrNull() ?: answers.filterKeys { ':' in it }.values.singleOrNull()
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

    private fun articles(scene: ObjectNode, language: RuleLanguage): Map<String, String> = buildMap {
        for (card in scene.path("gmReferences").path("cards")) {
            val key = card.path("id").asText()
            catalogAnswer(key, language)?.let { put(key, it) }
        }
        val rules = scene.path("rulesReference")
        for (card in rules.path("cards").take(rules.path("matched").asInt())) {
            val key = card.path("id").asText()
            put(key, article(key, language))
        }
    }

    private fun article(key: String, language: RuleLanguage): String {
        val card = DirectorRules.article(key, language)
        val source = when (language) {
            RuleLanguage.RU -> "Справочник правил 5.2.1, с. "
            RuleLanguage.EN -> "SRD 5.2.1, p. "
        }
        return card.getValue("rule") + " (" + source + card.getValue("section") + ")" + scope(key, language)
    }

    private fun scope(key: String, language: RuleLanguage): String {
        if (key != "TOPPLE") return ""
        return when (language) {
            RuleLanguage.EN -> " Pilot group combat currently supports Topple only against a Commoner without active Concentration."
            RuleLanguage.RU -> " В групповом бою пока можно опрокинуть только обывателя без активной концентрации."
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
        private val explanation = Regex(
            "(?iuU)(?:как работа(?:ет|ют)|что означает|объясни правило|how (?:does|do)|explain the rule)\\s+[^?!,;]{1,105}\\??",
        )
    }
}
