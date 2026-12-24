package ai.aetherion.skin

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.WorldEntity
import ai.aetherion.observer.AppearanceKey
import ai.aetherion.observer.EntityKnowledge
import ai.aetherion.observer.EntityRef
import ai.aetherion.observer.ObserverProjection
import ai.aetherion.observer.ObserverView
import ai.aetherion.observer.ProjectionEntity
import ai.aetherion.observer.ProjectionInput

internal val worlds = listOf("fantasy", "dieselpunk", "science", "noir", "ocean", "frontier").map(::WorldSkinId)
internal val observer = ActorId("observer")
internal val other = ActorId("other")
internal val apparentKey = AppearanceKey("object.apparent")
internal val actualKey = AppearanceKey("object.identified")
internal val turnsKey = MessageKey("turns.remaining")

internal fun dictionaries(): List<SkinDictionary> = worlds.flatMap { world ->
    SkinLocale.entries.map { locale -> fixtureDictionary(world, locale) }
}

internal fun fixtureDictionary(world: WorldSkinId, locale: SkinLocale): SkinDictionary {
    val ru = locale == SkinLocale.RU
    val messages = mapOf(
        MessageKey("object.apparent.name") to if (ru) "Завёрнутый предмет ${world.raw}" else "Wrapped object ${world.raw}",
        MessageKey("object.actual.name") to if (ru) "Секретный посох ${world.raw}" else "Secret staff ${world.raw}",
        MessageKey("object.description") to if (ru) "Перед вами {name}." else "You see {name}.",
        turnsKey to if (ru) {
            "{count, plural, one{# ход} few{# хода} many{# ходов} other{# хода}}"
        } else {
            "{count, plural, one{# turn} other{# turns}}"
        },
    )
    val appearances = mapOf(
        apparentKey to SkinAppearance(MessageKey("object.apparent.name"), MessageKey("object.description")),
        actualKey to SkinAppearance(MessageKey("object.actual.name"), MessageKey("object.description")),
    )
    return SkinDictionary(world, locale, messages, appearances)
}

internal fun projected(hp: Int = 10, knowledge: Map<ActorId, EntityKnowledge> = emptyMap()): ObserverView {
    val entity = ProjectionEntity(
        entity = WorldEntity(EntityId("secret-staff-internal"), BlueprintId("secret-staff-blueprint")),
        publicRef = EntityRef("b16ef21b-73ee-438d-b752-bb34da84b22e"),
        publicAppearanceKey = apparentKey,
        identifiedAppearanceKey = actualKey,
        owner = observer,
        visibleTo = setOf(observer, other),
        hp = HitPoints(hp),
        maxHp = HitPoints(hp + 5),
        armorClass = ArmorClass(17),
        knowledge = knowledge,
    )
    return ObserverProjection().project(ProjectionInput(5, listOf(entity)), observer)
}
