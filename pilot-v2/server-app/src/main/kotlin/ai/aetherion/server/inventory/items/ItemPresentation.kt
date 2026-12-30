package ai.aetherion.server

import ai.aetherion.ai.DiegeticSkin
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.WorldEntity
import ai.aetherion.observer.ObserverProjection
import ai.aetherion.observer.ProjectionEntity
import ai.aetherion.observer.ProjectionInput
import ai.aetherion.skin.IcuWorldSkin
import ai.aetherion.skin.ItemDictionaries
import ai.aetherion.skin.ItemText
import ai.aetherion.skin.SkinLocale
import ai.aetherion.skin.SkinnedObserverView
import ai.aetherion.skin.WorldSkinId

fun interface ObserverOutputPort {
    fun send(view: SkinnedObserverView)
}

internal class ItemPresentation(skin: DiegeticSkin) {
    private val world = WorldSkinId(skin.worldStyle ?: "default")
    private val renderer = IcuWorldSkin(
        ItemDictionaries.forWorld(
            world,
            skin.modelGlb,
            ItemText(skin.nameRu, skin.descriptionRu),
            ItemText(skin.nameEn, skin.descriptionEn),
        ),
    )

    fun render(grant: ItemGrant, item: WorldEntity, observer: ActorId, locale: SkinLocale, version: Long): SkinnedObserverView {
        require(grant.seats.any { it.id == observer })
        val entity = ProjectionEntity(
            item,
            grant.publicRef,
            ItemDictionaries.unknown,
            ItemDictionaries.identified,
            grant.owner,
            visibleTo = grant.seats.map { it.id }.toSet(),
            knowledge = grant.seats.associate { it.id to it.knowledge },
        )
        val view = ObserverProjection().project(ProjectionInput(version, listOf(entity)), observer)
        return renderer.render(view, world, locale)
    }
}
