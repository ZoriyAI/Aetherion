package ai.aetherion.skin

import java.util.Collections

/** Authored ICU syntax and untrusted literal text are different input types. */
sealed interface MessageTemplate {
    data class Icu(val pattern: String) : MessageTemplate
    data class Literal(val text: String) : MessageTemplate
}

class MessageBundle(messages: Map<SkinLocale, Map<MessageKey, MessageTemplate>>) {
    val messages: Map<SkinLocale, Map<MessageKey, MessageTemplate>> = Collections.unmodifiableMap(
        messages.mapValues { (_, entries) -> Collections.unmodifiableMap(LinkedHashMap(entries)) },
    )
}

/** Implementations validate both locales, reject missing keys/variables, and never reparse values. */
interface MessageFormatterPort {
    fun validate(bundle: MessageBundle)
    fun format(bundle: MessageBundle, locale: SkinLocale, key: MessageKey, arguments: Map<String, MessageArgument> = emptyMap()): String
}
