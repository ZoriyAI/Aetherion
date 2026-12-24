package ai.aetherion.skin

import ai.aetherion.observer.ObserverEntityView
import ai.aetherion.observer.ObserverView

/** World presentation depends on our port; the default adapter owns all ICU details. */
class IcuWorldSkin(dictionaries: List<SkinDictionary>, private val formatter: MessageFormatterPort = Icu4jMessageFormatterAdapter()) :
    WorldSkin {
    private val dictionaries = SkinDictionaries(dictionaries)

    init {
        this.dictionaries.all().map { it.worldId }.distinct().forEach {
            formatter.validate(this.dictionaries.bundle(it))
        }
    }

    override fun render(view: ObserverView, worldId: WorldSkinId, locale: SkinLocale): SkinnedObserverView {
        val dictionary = dictionaries.get(worldId, locale)
        return SkinnedObserverView(view, worldId, locale, view.entities.map { renderEntity(it, dictionary) })
    }

    override fun format(worldId: WorldSkinId, locale: SkinLocale, key: MessageKey, arguments: Map<String, MessageArgument>): String =
        formatter.format(dictionaries.bundle(worldId), locale, key, arguments)

    private fun renderEntity(entity: ObserverEntityView, dictionary: SkinDictionary): SkinnedEntityView {
        val appearance = dictionary.appearances[entity.appearanceKey]
            ?: throw SkinFailure(SkinError.MISSING_APPEARANCE)
        val name = entity.personalAlias ?: format(dictionary.worldId, dictionary.locale, appearance.nameKey)
        val arguments = mapOf("name" to MessageArgument.Text(name))
        val description = format(dictionary.worldId, dictionary.locale, appearance.descriptionKey, arguments)
        return SkinnedEntityView(entity, name, description, appearance.modelGlb)
    }
}
