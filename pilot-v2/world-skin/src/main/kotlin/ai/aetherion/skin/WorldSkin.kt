package ai.aetherion.skin

import ai.aetherion.observer.ObserverEntityView
import ai.aetherion.observer.ObserverView
import java.util.Collections

@JvmInline
value class WorldSkinId(val raw: String) {
    init {
        require(raw.isNotBlank()) { "world_skin_id_required" }
    }
}

@JvmInline
value class MessageKey(val raw: String) {
    init {
        require(raw.isNotBlank()) { "message_key_required" }
    }
}

enum class SkinLocale(val languageTag: String) { RU("ru-RU"), EN("en-US") }

sealed interface MessageArgument {
    data class Text(val value: String) : MessageArgument
    data class Count(val value: Long) : MessageArgument
    data class Decimal(val value: Double) : MessageArgument {
        init {
            require(value.isFinite()) { "decimal_argument_must_be_finite" }
        }
    }
}

/** External presentation library types never appear in this port. */
interface WorldSkin {
    fun render(view: ObserverView, worldId: WorldSkinId, locale: SkinLocale): SkinnedObserverView
    fun format(worldId: WorldSkinId, locale: SkinLocale, key: MessageKey, arguments: Map<String, MessageArgument> = emptyMap()): String
}

data class SkinnedEntityView(val source: ObserverEntityView, val displayName: String, val description: String, val modelGlb: String?)

/** Source is the exact immutable disclosure result, so skin cannot alter any mechanic. */
class SkinnedObserverView internal constructor(
    val source: ObserverView,
    val worldId: WorldSkinId,
    val locale: SkinLocale,
    entities: List<SkinnedEntityView>,
) {
    val entities: List<SkinnedEntityView> = Collections.unmodifiableList(ArrayList(entities))
}

enum class SkinError {
    DUPLICATE_DICTIONARY,
    INCOMPLETE_LOCALES,
    KEY_SET_MISMATCH,
    MISSING_DICTIONARY,
    MISSING_APPEARANCE,
    MISSING_MESSAGE,
    MISSING_ARGUMENT,
    INVALID_PATTERN,
    INVALID_ARGUMENT,
}

class SkinFailure(val reason: SkinError, cause: Throwable? = null) : IllegalArgumentException(reason.name, cause)
