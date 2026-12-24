package ai.aetherion.skin

import com.ibm.icu.text.MessageFormat
import com.ibm.icu.text.MessagePattern
import com.ibm.icu.util.ULocale

/** Sole owner of ICU types. All formatter/parser instances are confined to one invocation. */
class Icu4jMessageFormatterAdapter : MessageFormatterPort {
    override fun validate(bundle: MessageBundle) {
        validateKeys(bundle)
        bundle.messages.forEach { (locale, messages) ->
            messages.values.filterIsInstance<MessageTemplate.Icu>().forEach { formatter(it.pattern, locale) }
        }
    }

    override fun format(bundle: MessageBundle, locale: SkinLocale, key: MessageKey, arguments: Map<String, MessageArgument>): String {
        validateKeys(bundle)
        return when (val template = bundle.messages.getValue(locale)[key]) {
            null -> throw SkinFailure(SkinError.MISSING_MESSAGE)
            is MessageTemplate.Literal -> template.text
            is MessageTemplate.Icu -> formatPattern(template.pattern, locale, arguments)
        }
    }

    private fun validateKeys(bundle: MessageBundle) {
        if (bundle.messages.keys != SkinLocale.entries.toSet()) throw SkinFailure(SkinError.INCOMPLETE_LOCALES)
        if (bundle.messages.values.map { it.keys }.distinct().size != 1) {
            throw SkinFailure(SkinError.KEY_SET_MISMATCH)
        }
    }

    private fun formatPattern(pattern: String, locale: SkinLocale, arguments: Map<String, MessageArgument>): String {
        val format = formatter(pattern, locale)
        if (!arguments.keys.containsAll(argumentNames(pattern))) throw SkinFailure(SkinError.MISSING_ARGUMENT)
        return try {
            format.format(arguments.mapValues { (_, argument) -> unwrap(argument) })
        } catch (failure: IllegalArgumentException) {
            throw SkinFailure(SkinError.INVALID_ARGUMENT, failure)
        }
    }

    private fun argumentNames(pattern: String): Set<String> {
        val parsed = MessagePattern(pattern)
        return (0 until parsed.countParts()).map(parsed::getPart)
            .filter { it.type == MessagePattern.Part.Type.ARG_NAME || it.type == MessagePattern.Part.Type.ARG_NUMBER }
            .map(parsed::getSubstring).toSet()
    }

    private fun unwrap(argument: MessageArgument): Any = when (argument) {
        is MessageArgument.Text -> argument.value
        is MessageArgument.Count -> argument.value
        is MessageArgument.Decimal -> argument.value
    }

    private fun formatter(pattern: String, locale: SkinLocale): MessageFormat = try {
        MessageFormat(pattern, ULocale.forLanguageTag(locale.languageTag))
    } catch (failure: IllegalArgumentException) {
        throw SkinFailure(SkinError.INVALID_PATTERN, failure)
    }
}
