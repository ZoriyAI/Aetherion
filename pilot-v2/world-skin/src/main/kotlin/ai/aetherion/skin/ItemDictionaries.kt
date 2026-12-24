package ai.aetherion.skin

import ai.aetherion.observer.AppearanceKey

/** Static fallback belongs to localization. World-authored names stay literal in both languages. */
object ItemDictionaries {
    val unknown = AppearanceKey("item.unknown")
    val identified = AppearanceKey("item.identified")
    private val fallback = SkinAppearance(MessageKey("unknown.title"), MessageKey("unknown.text"))
    private val title = MessageKey("item.title")
    private val description = MessageKey("item.text")

    fun forWorld(world: WorldSkinId, model: String?, russian: ItemText, english: ItemText): List<SkinDictionary> {
        val appearances = mapOf(unknown to fallback, identified to SkinAppearance(title, description, model))
        return SkinLocale.entries.map { locale ->
            val item = when (locale) {
                SkinLocale.RU -> russian
                SkinLocale.EN -> english
            }
            val literal = mapOf(title to item.title, description to item.description)
            SkinDictionary(world, locale, publicMessages(locale), appearances, literal)
        }
    }

    private fun publicMessages(locale: SkinLocale): Map<MessageKey, String> = when (locale) {
        SkinLocale.RU -> mapOf(
            fallback.nameKey to "Неопознанный предмет",
            fallback.descriptionKey to "Свойства пока неизвестны.",
        )
        SkinLocale.EN -> mapOf(
            fallback.nameKey to "Unidentified item",
            fallback.descriptionKey to "Its properties are unknown.",
        )
    }
}

data class ItemText(val title: String, val description: String)
