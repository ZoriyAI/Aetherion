package ai.aetherion.observer

import ai.aetherion.domain.ContainerComponent
import ai.aetherion.domain.MaterialPartsComponent
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.domain.WorldEntity
import java.util.Collections

/** Deliberate flat disclosure. Never serialize the object graph or a key's target. */
data class ItemInspection internal constructor(val weapon: WeaponInspection?, val materials: Map<String, String>, val capacityLb: Double?)

data class WeaponInspection internal constructor(
    val code: String,
    val damage: String,
    val versatile: String?,
    val type: String,
    val hands: Int,
    val light: Boolean,
)

internal fun WorldEntity.inspectItem(): ItemInspection {
    val materials = get<MaterialPartsComponent>()?.parts.orEmpty().entries.associate { it.key.raw to it.value.raw }
    return ItemInspection(
        get<WeaponComponent>()?.inspect(),
        Collections.unmodifiableMap(materials),
        get<ContainerComponent>()?.capacityLb?.value,
    )
}

private fun WeaponComponent.inspect() = WeaponInspection(
    weaponId.raw,
    damage?.let { "${it.count.value}d${it.sides.value}" } ?: requireNotNull(fixedDamage).toString(),
    versatileDamage?.let { "${it.count.value}d${it.sides.value}" },
    damageType.name,
    handsRequired.value,
    WeaponProperty.LIGHT in properties,
)
