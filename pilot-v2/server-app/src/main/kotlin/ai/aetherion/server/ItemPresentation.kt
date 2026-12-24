package ai.aetherion.server

import ai.aetherion.ai.DiegeticSkin
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.WorldEntity
import ai.aetherion.observer.AppearanceKey
import ai.aetherion.observer.ObserverProjection
import ai.aetherion.observer.ProjectionEntity
import ai.aetherion.observer.ProjectionInput
import ai.aetherion.skin.IcuWorldSkin
import ai.aetherion.skin.MessageKey
import ai.aetherion.skin.SkinAppearance
import ai.aetherion.skin.SkinDictionary
import ai.aetherion.skin.SkinLocale
import ai.aetherion.skin.SkinnedObserverView
import ai.aetherion.skin.WorldSkinId

fun interface ObserverOutputPort {
    fun send(view: SkinnedObserverView)
}

internal class ItemPresentation(private val skin: DiegeticSkin) {
    private val world = WorldSkinId(skin.worldStyle ?: "default")
    private val publicKey = AppearanceKey("item.unknown")
    private val identifiedKey = AppearanceKey("item.identified")
    private val appearance = SkinAppearance(MessageKey("item.title"), MessageKey("item.text"), skin.modelGlb)
    private val fallback = SkinAppearance(MessageKey("unknown.title"), MessageKey("unknown.text"))
    private val renderer = IcuWorldSkin(SkinLocale.entries.map(::dictionary))

    fun render(grant: ItemGrant, item: WorldEntity, observer: ActorId, locale: SkinLocale, version: Long): SkinnedObserverView {
        require(grant.seats.any { it.id == observer })
        val entity = ProjectionEntity(
            item,
            grant.publicRef,
            publicKey,
            identifiedKey,
            grant.owner,
            visibleTo = grant.seats.map { it.id }.toSet(),
            knowledge = grant.seats.associate { it.id to it.knowledge },
        )
        val view = ObserverProjection().project(ProjectionInput(version, listOf(entity)), observer)
        return renderer.render(view, world, locale)
    }

    private fun dictionary(locale: SkinLocale): SkinDictionary {
        val ru = locale == SkinLocale.RU
        val unidentified = mapOf(
            fallback.nameKey to if (ru) "Неопознанный предмет" else "Unidentified item",
            fallback.descriptionKey to if (ru) "Свойства пока неизвестны." else "Its properties are unknown.",
        )
        val literal = mapOf(
            appearance.nameKey to if (ru) skin.nameRu else skin.nameEn,
            appearance.descriptionKey to if (ru) skin.descriptionRu else skin.descriptionEn,
        )
        return SkinDictionary(world, locale, unidentified, mapOf(publicKey to fallback, identifiedKey to appearance), literal)
    }
}
