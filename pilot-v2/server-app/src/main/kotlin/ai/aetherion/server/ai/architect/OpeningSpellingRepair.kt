package ai.aetherion.server

import com.fasterxml.jackson.databind.node.ObjectNode

/**
 * One CREATE/EDIT invocation owns its rejected proposal. Only a complete proposal returned after
 * roster and anchor validation can be retained. A failed speculative parse cannot freeze the world.
 * The second answer still goes through the unmodified full parser before any facts are compared.
 */
internal class OpeningSpellingRepair(private val group: Company) {
    private var previous: ObjectNode? = null
    private var fields = emptyList<String>()

    /** The model receives rejected data only in the existing second request, never in an audit code. */
    fun constrain(context: ObjectNode) {
        val draft = previous ?: return
        val repair = context.putObject("openingSpellingRepair")
        repair.set<ObjectNode>("draft", draft.deepCopy())
        repair.putArray("fields").also { array -> fields.forEach { array.add(it) } }
    }

    /** Compare every retained value and the complete key set, even for unconstrained providers. */
    fun <T> validate(raw: String, parse: (String) -> T): T {
        val result = try {
            parse(raw)
        } catch (invalid: InvalidCampaignDraft) {
            if (previous == null && invalid.reason.startsWith("MIXED_WORD:")) {
                val draft = trialJson.readTree(raw) as ObjectNode
                fields = mixedDraftFields(group, draft)
                previous = draft
            }
            throw invalid
        }
        val before = previous ?: return result
        val after = trialJson.readTree(raw) as ObjectNode
        val sameSize = before.size() == after.size()
        val unchanged = before.fieldNames().asSequence().all { key ->
            after.has(key) && (key in fields || before[key] == after[key])
        }
        draftRequirement(sameSize && unchanged, "SPELLING_REPAIR_CHANGED_FACTS")
        return result
    }
}
