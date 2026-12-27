package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.node.ObjectNode

/** General explanations only. Even a malformed response cannot become NEWS, a receipt or a command. */
internal class RuleQuestion(private val catalog: SqliteCatalogAdapter) {
    fun resolve(scene: ObjectNode, model: (String) -> String): String? {
        val current = scene.path("current")
        if (current.path("kind").asText() != "QUESTION" || !explanation.matches(current.path("words").asText().trim())) return null
        val answers = articles(scene)
        if (answers.isEmpty()) return null
        val query = scene.deepCopy().retain("current", "rulesReference", "gmReferences", "toolObservation")
        query.set<ObjectNode>("articleKeys", trialJson.valueToTree(answers.keys + "CLARIFY"))
        val raw = model(query.toString())
        return modelOutput {
            val choice = decodeStory(raw, SceneOffer::class.java)
            require(choice.kind == "ANSWER" && choice.development.isEmpty())
            val reply = if (choice.reply == "CLARIFY") clarification(answers) else answers[choice.reply]
            trialJson.writeValueAsString(choice.copy(reply = requireNotNull(reply)))
        }
    }

    private fun clarification(answers: Map<String, String>): String {
        val article = answers.values.singleOrNull() ?: answers.filterKeys { ':' in it }.values.singleOrNull()
        val prompt = "Уточните, какое правило или свойство вы хотите разобрать."
        if (article == null || article.length > 480) return prompt
        return "Возможно, вы имели в виду это правило. $article $prompt"
    }

    private fun articles(scene: ObjectNode): Map<String, String> = buildMap {
        for (card in scene.path("gmReferences").path("cards")) {
            val key = card.path("id").asText()
            catalogAnswer(key)?.let { put(key, it) }
        }
        val rules = scene.path("rulesReference")
        for (card in rules.path("cards").take(rules.path("matched").asInt())) {
            val key = card.path("id").asText()
            put(key, article(card))
        }
    }

    private fun article(card: JsonNode) = card.path("rule").asText() + " (SRD 5.2.1, с. " + card.path("section").asText() + ")"

    private fun catalogAnswer(key: String): String? {
        val id = BlueprintId(key)
        val record = catalog.findRecord(id) ?: return null
        if (record.admission != CatalogAdmission.ACCEPTED || record.domain !in setOf(CatalogDomain.SPELL, CatalogDomain.WEAPON)) return null
        val text = catalog.localizedText(id, "RU")
        val mastery = record.facts.equipment?.weapon?.mastery?.name?.let { DirectorRules.rule(it) }
        val extra = if (mastery == null) "" else " Обычная атака не требует мастерства. $mastery"
        val reply = text.name + ". " + text.description + extra
        return reply.takeIf { it.length <= 600 && monetaryTerms(it).isEmpty() }
    }

    companion object {
        private val explanation = Regex(
            "(?iuU)(?:как работа(?:ет|ют)|что означает|объясни правило|how (?:does|do)|explain the rule)\\s+[^?!,;]{1,105}\\??",
        )
    }
}
