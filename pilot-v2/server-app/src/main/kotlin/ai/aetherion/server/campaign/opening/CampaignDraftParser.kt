package ai.aetherion.server

import ai.aetherion.ai.OpeningSpellingText
import ai.aetherion.ai.StoryRole
import com.fasterxml.jackson.core.JsonProcessingException
import com.fasterxml.jackson.databind.node.ObjectNode
import java.text.Normalizer

/** Safe diagnostic code only; never include generated text or unknown field names. */
internal class InvalidCampaignDraft(val reason: String, cause: Throwable? = null) : IllegalArgumentException(reason, cause)

private val missingText = setOf(
    "null", "undefined", "unknown", "n/a", "tbd", "none", "todo", "placeholder",
    "неизвестно", "нет данных", "не указано", "пусто", "отсутствует",
)
private val draftFields = StoryRole.ARCHITECT.fields.toSet()
internal val pastFields = setOf("pastWitness", "pastHours", "pastAccount")
private val neighbourFields = setOf("secondPerson", "secondNeed", "thirdPerson", "thirdNeed")
private val invisibleDraftCharacters = Regex("[\\p{M}\\p{Z}\\p{C}\\u115F\\u1160\\u2800\\u3164\\uFFA0]")

/** Pure proposal boundary. Saved campaigns keep their separate, backwards-compatible reader. */
internal fun parseCampaignDraft(group: Company, raw: String): CampaignSessionV2 = parseNewDraft(group, raw)

private fun parseNewDraft(group: Company, raw: String, retainedFields: Set<String> = emptySet()): CampaignSessionV2 {
    draftRequirement(raw.length in 2..8192, "DOCUMENT_SIZE")
    val node = try {
        trialJson.readTree(raw)
    } catch (_: JsonProcessingException) {
        throw InvalidCampaignDraft("MALFORMED_JSON")
    }
    draftRequirement(node is ObjectNode, "OBJECT_REQUIRED")
    val objectNode = node as ObjectNode
    val fields = objectNode.fieldNames().asSequence().toSet()
    draftRequirement((fields - draftFields - neighbourFields - pastFields - ResidentRoles.fields).isEmpty(), "UNKNOWN_FIELD")
    draftFields.forEach { draftRequirement(it in fields, "MISSING_FIELD:$it") }
    fields.forEach { draftRequirement(objectNode.path(it).isTextual, "TEXT_REQUIRED:$it") }
    val world = draftSetting(objectNode)
    checkDraftLanguage(group, objectNode, retainedFields)
    val stated = monetaryTerms(group.premise)
    draftRequirement(objectNode.all { stated.containsAll(monetaryTerms(it.textValue())) }, "UNSUPPORTED_PRICE")
    val cast = draftCast(objectNode, world)
    draftRequirement(cast.namesakes(group, world).isEmpty(), "RESIDENT_IS_HERO")
    draftRequirement(cast.keys().all { cast.person(it, world).length <= SceneResidents.NAME_LIMIT }, "RESIDENT_NAME_TOO_LONG")
    val past = parsePast(objectNode, cast)
    mixedDraftFields(group, objectNode).firstOrNull()?.let { throw InvalidCampaignDraft("MIXED_WORD:$it") }
    return CampaignSessionV2(
        CampaignSessionV1.initial(group, world),
        emptyMap(),
        0,
        null,
        null,
        null,
        residents = cast,
        placeHistory = past,
    )
}

private val mixedWord = Regex(
    """\p{IsCyrillic}\p{M}*[\p{IsHan}\p{IsLatin}\p{IsGreek}]|[\p{IsHan}\p{IsLatin}\p{IsGreek}]\p{M}*\p{IsCyrillic}""",
)

/**
 * Owns mixed-word admission for [parseCampaignDraft] and [OpeningSpellingRepair], in diagnostic order.
 * Only whole words supplied by players or the accepted world dictionary are exempt; a proposed name cannot
 * authorize itself. Compatibility probes cover mathematical letters and canonical combining sequences while
 * leaving the source [Company] and draft untouched. This is a Cyrillic contamination check, not language detection.
 */
internal fun mixedDraftFields(group: Company, node: ObjectNode): List<String> = mixedDraftWords(group, node).keys.toList()

/** Authorization compares NFKC probes. Repairs refer to the exact original tokens, never to a normalized draft. */
internal fun mixedDraftWords(group: Company, node: ObjectNode): Map<String, Set<String>> {
    val vocabulary = group.spellingSources().asSequence().flatMap(OpeningSpellingText::words).map(::probeWord).toSet()
    val fields = draftFields + neighbourFields + ResidentRoles.fields + "pastAccount"
    return fields.associateWith { field ->
        OpeningSpellingText.words(node.path(field).asText()).filter {
            val word = probeWord(it)
            mixedWord.containsMatchIn(word) && word !in vocabulary
        }.toSet()
    }.filterValues { it.isNotEmpty() }
}

private fun probeWord(text: String) = Normalizer.normalize(text, Normalizer.Form.NFKC)

private fun draftCast(objectNode: ObjectNode, world: Setting): SceneResidents {
    val second = draftNeighbour(objectNode, "second")
    val third = draftNeighbour(objectNode, "third")
    draftRequirement(third == null || second != null, "RESIDENT_GAP")
    val people = listOfNotNull(second, third)
    try {
        SceneResidents.distinct(people, world)
    } catch (failure: IllegalArgumentException) {
        throw InvalidCampaignDraft("DUPLICATE_RESIDENT", failure)
    }
    val needs = listOf("need", "secondNeed", "thirdNeed").take(people.size + 1)
    val goals = needs.map { comparable(objectNode, it).trimEnd('.', '!', '?', '…').trimEnd() }
    draftRequirement(goals.distinct().size == goals.size, "DUPLICATE_RESIDENT_NEED")
    val cast = SceneResidents(people)
    return cast.copy(roles = ResidentRoles.parse(objectNode, cast.keys()))
}

private fun draftSetting(node: ObjectNode): Setting {
    draftFields.forEach { draftText(node, it, 600) }
    draftRequirement(comparable(node, "central") != comparable(node, "side"), "DUPLICATE_OPPORTUNITY")
    return Setting(
        node.path("place").textValue(),
        node.path("person").textValue(),
        node.path("need").textValue(),
        node.path("opening").textValue(),
        node.path("central").textValue(),
        node.path("side").textValue(),
    )
}

private fun draftNeighbour(node: ObjectNode, key: String): Neighbour? {
    val personField = key + "Person"
    val needField = key + "Need"
    draftRequirement(node.has(personField) == node.has(needField), "INCOMPLETE_PAIR:$key")
    if (!node.has(personField)) return null
    val person = node.path(personField).textValue()
    val need = node.path(needField).textValue()
    if (person.isEmpty() && need.isEmpty()) return null
    draftText(node, personField, 120)
    draftText(node, needField, 240)
    return Neighbour(person, need)
}

private val draftLoop = Regex("""(?iuU)\b(\p{L}{2,})(?:[\s,.!?—-]+\1\b){5}""")

internal fun draftText(node: ObjectNode, field: String, limit: Int) {
    val text = node.path(field).textValue()
    try {
        text.publicLine(limit)
    } catch (failure: IllegalArgumentException) {
        throw InvalidCampaignDraft("INVALID_TEXT:$field", failure)
    }
    draftRequirement(!draftLoop.containsMatchIn(text), "REPEATED_TEXT:$field")
    val visible = invisibleDraftCharacters.replace(text, "")
    draftRequirement(visible.isNotEmpty() && visible.any { it.isLetterOrDigit() }, "INVISIBLE_TEXT:$field")
    draftRequirement(comparable(node, field).trimEnd('.', '!', '?') !in missingText, "MISSING_VALUE:$field")
}

private fun comparable(node: ObjectNode, field: String) =
    Normalizer.normalize(node.path(field).textValue(), Normalizer.Form.NFKC).trim().replace(Regex("\\s+"), " ").lowercase()

/** A repeated public field adds no witness evidence. No semantic inference is attempted. */
internal fun distinctPast(node: ObjectNode) {
    fun normalized(key: String) = comparable(node, key).trimEnd('.', '!', '?', '…')
    val account = normalized("pastAccount")
    val public = node.fieldNames().asSequence().filterNot { it in pastFields || it == "feet" }
    draftRequirement(public.none { normalized(it) == account }, "REPEATED_PAST")
}

internal fun draftRequirement(valid: Boolean, reason: String) {
    if (!valid) throw InvalidCampaignDraft(reason)
}

/** A new district cannot replace world threads or define prices. The campaign owns those values. */
@JvmRecord
internal data class DistrictProposal(val district: District, val feet: Int, val past: PlaceHistory?)

internal fun parseDistrict(group: Company, world: Setting, raw: String): DistrictProposal {
    draftRequirement(raw.length in 2..8192, "DOCUMENT_SIZE")
    val node = try {
        trialJson.readTree(raw) as? ObjectNode ?: throw InvalidCampaignDraft("OBJECT_REQUIRED")
    } catch (_: JsonProcessingException) {
        throw InvalidCampaignDraft("MALFORMED_JSON")
    }
    val required = setOf("place", "person", "need", "opening", "feet") + neighbourFields
    draftRequirement(node.fieldNames().asSequence().toSet() - pastFields - ResidentRoles.fields == required, "DISTRICT_FIELDS")
    draftRequirement(node.all { it.isTextual }, "TEXT_REQUIRED")
    val feet = node.remove("feet").textValue()
    draftRequirement(feet in (DISTANCE_STEP_FEET..3000 step DISTANCE_STEP_FEET).map(Int::toString), "INVALID_DISTANCE")
    draftText(node, "place", 120)
    draftText(node, "person", 120)
    draftText(node, "need", 240)
    node.put("central", world.central).put("side", world.side)
    // These threads were accepted earlier; validate only the new district's prose.
    val generated = parseNewDraft(group, node.toString(), setOf("central", "side"))
    return DistrictProposal(generated.district(), feet.toInt(), generated.placeHistory)
}
