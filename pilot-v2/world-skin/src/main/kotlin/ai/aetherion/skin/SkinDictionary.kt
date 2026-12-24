package ai.aetherion.skin

import ai.aetherion.observer.AppearanceKey
import java.util.Collections

data class SkinAppearance(val nameKey: MessageKey, val descriptionKey: MessageKey, val modelGlb: String? = null)

/** Data supplied by the world pack. All maps are detached from caller-owned maps. */
class SkinDictionary(
    val worldId: WorldSkinId,
    val locale: SkinLocale,
    messages: Map<MessageKey, String>,
    appearances: Map<AppearanceKey, SkinAppearance>,
    literalMessages: Map<MessageKey, String> = emptyMap(),
) {
    val messages: Map<MessageKey, String> = Collections.unmodifiableMap(LinkedHashMap(messages))
    val appearances: Map<AppearanceKey, SkinAppearance> = Collections.unmodifiableMap(LinkedHashMap(appearances))
    val literalMessages: Map<MessageKey, String> = Collections.unmodifiableMap(LinkedHashMap(literalMessages))
    val templates: Map<MessageKey, MessageTemplate> = Collections.unmodifiableMap(
        messages.mapValues { MessageTemplate.Icu(it.value) } + literalMessages.mapValues { MessageTemplate.Literal(it.value) },
    )

    init {
        require(messages.keys.intersect(literalMessages.keys).isEmpty()) { "duplicate_message_key" }
    }

    /** Use for catalog/user names: braces, apostrophes, # and markup remain exact literal data. */
    fun withLiteralMessage(key: MessageKey, text: String): SkinDictionary = SkinDictionary(
        worldId,
        locale,
        messages - key,
        appearances,
        literalMessages + (key to text),
    )
}

internal class SkinDictionaries(dictionaries: List<SkinDictionary>) {
    private val indexed = dictionaries.associateBy { it.worldId to it.locale }

    init {
        if (indexed.size != dictionaries.size) throw SkinFailure(SkinError.DUPLICATE_DICTIONARY)
        if (indexed.isEmpty()) throw SkinFailure(SkinError.INCOMPLETE_LOCALES)
        dictionaries.groupBy { it.worldId }.values.forEach(::validateWorld)
        if (dictionaries.map { it.appearances.keys }.distinct().size != 1) {
            throw SkinFailure(SkinError.KEY_SET_MISMATCH)
        }
        dictionaries.forEach(::validateReferences)
    }

    fun get(worldId: WorldSkinId, locale: SkinLocale): SkinDictionary =
        indexed[worldId to locale] ?: throw SkinFailure(SkinError.MISSING_DICTIONARY)

    fun all(): Collection<SkinDictionary> = indexed.values

    fun bundle(worldId: WorldSkinId): MessageBundle = MessageBundle(
        SkinLocale.entries.associateWith { get(worldId, it).templates },
    )

    private fun validateWorld(dictionaries: List<SkinDictionary>) {
        if (dictionaries.map { it.locale }.toSet() != SkinLocale.entries.toSet()) {
            throw SkinFailure(SkinError.INCOMPLETE_LOCALES)
        }
        if (dictionaries.map { it.templates.keys }.distinct().size != 1) {
            throw SkinFailure(SkinError.KEY_SET_MISMATCH)
        }
    }

    private fun validateReferences(dictionary: SkinDictionary) {
        dictionary.appearances.values.forEach { appearance ->
            if (appearance.nameKey !in dictionary.templates || appearance.descriptionKey !in dictionary.templates) {
                throw SkinFailure(SkinError.MISSING_MESSAGE)
            }
        }
    }
}
