package ai.aetherion.server

import ai.aetherion.ai.OpeningSpellingText
import com.fasterxml.jackson.databind.node.ObjectNode
import java.text.Normalizer

// A single unintroduced lowercase Latin word with a diacritic inside Cyrillic prose
// is a narrow generation fault. This is not a language detector or a word blacklist.
private val inlineLatin = Regex("""(?<=\p{IsCyrillic})\s+([\p{IsLatin}\p{M}]+)\s+(?=\p{IsCyrillic})""")
private val latinPhrase = Regex("""\p{IsLatin}[\p{IsLatin}\p{M}]*\s+\p{IsLatin}[\p{IsLatin}\p{M}]*""")
private val draftProse = setOf("need", "opening", "central", "side", "secondNeed", "thirdNeed", "pastAccount") + ResidentRoles.fields

/** Player vocabulary shared by the mixed-script and prose checks; draft names never authorize themselves. */
internal fun Company.spellingSources(): List<String> = listOf(premise) +
    heroes.flatMap { listOfNotNull(it.character, it.skin, it.heritage) } +
    worldTerms?.names.orEmpty().values

/** Only new Architect proposals pass here; accepted saves keep their existing reader. */
internal fun checkDraftLanguage(group: Company, node: ObjectNode, retainedFields: Set<String>) {
    if (group.worldTerms?.locale == "EN" || latinPhrase.containsMatchIn(group.premise)) return
    val supplied = group.spellingSources() + listOfNotNull(group.worldTerms?.let(trialJson::writeValueAsString)) +
        listOf("place", "person", "secondPerson", "thirdPerson").map { node.path(it).asText() }
    val vocabulary = supplied.flatMap { OpeningSpellingText.words(spellingNfc(it)).toList() }.toSet()
    for (field in draftProse - retainedFields) {
        val insertions = inlineLatin.findAll(spellingNfc(node.path(field).asText())).map { it.groupValues[1] }
        val foreign = insertions.any { word ->
            word.any { it.code > 127 } && word.filter(Char::isLetter).all(Char::isLowerCase) && word !in vocabulary
        }
        draftRequirement(!foreign, "MIXED_LANGUAGE:$field")
    }
}

private fun spellingNfc(text: String) = Normalizer.normalize(text, Normalizer.Form.NFC)
