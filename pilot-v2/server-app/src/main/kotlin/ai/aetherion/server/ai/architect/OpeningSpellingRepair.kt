package ai.aetherion.server

import ai.aetherion.ai.OpeningSpellingText
import com.fasterxml.jackson.databind.node.ObjectNode

/**
 * One CREATE/EDIT invocation owns its rejected proposal. Only a complete proposal returned after
 * roster and anchor validation can be retained. A failed speculative parse cannot freeze the world.
 * The second answer still goes through the unmodified full parser before any facts are compared.
 */
internal class OpeningSpellingRepair(private val group: Company) {
    private var previous: ObjectNode? = null
    private var words = emptyMap<String, Set<String>>()

    /** The model receives rejected data only in the existing second request, never in an audit code. */
    fun constrain(context: ObjectNode) {
        val draft = previous ?: return
        val repair = context.putObject("openingSpellingRepair")
        repair.set<ObjectNode>("draft", draft.deepCopy())
        repair.putArray("fields").also { array -> words.keys.forEach { array.add(it) } }
        repair.set<ObjectNode>("words", trialJson.valueToTree(words))
    }

    /** Compare every retained value and the complete key set, even for unconstrained providers. */
    fun <T> validate(raw: String, parse: (String) -> T): T {
        val result = try {
            parse(raw)
        } catch (invalid: InvalidCampaignDraft) {
            if (previous == null && invalid.reason.startsWith("MIXED_WORD:")) {
                val draft = trialJson.readTree(raw) as ObjectNode
                words = mixedDraftWords(group, draft)
                previous = draft
            }
            throw invalid
        }
        val before = previous ?: return result
        val after = trialJson.readTree(raw) as ObjectNode
        draftRequirement(preservesFacts(before, after), "SPELLING_REPAIR_CHANGED_FACTS")
        return result
    }

    private fun preservesFacts(before: ObjectNode, after: ObjectNode): Boolean {
        val locale = group.worldTerms?.locale ?: OpeningSpellingText.premiseLocale(group.premise)
        if (before.size() != after.size()) return false
        return before.fieldNames().asSequence().all { key ->
            val damaged = words[key]
            when {
                !after.has(key) -> false
                damaged == null -> before[key] == after[key]
                else -> OpeningSpellingText(before[key].asText(), damaged).accepts(after[key].asText(), locale)
            }
        }
    }
}
