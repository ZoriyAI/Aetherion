package ai.aetherion.server

import ai.aetherion.domain.ActiveMagicState
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Charges
import ai.aetherion.domain.Component
import ai.aetherion.domain.ConsumableComponent
import ai.aetherion.domain.ContainerComponent
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Hands
import ai.aetherion.domain.ItemUseId
import ai.aetherion.domain.KeyComponent
import ai.aetherion.domain.LightEmitterComponent
import ai.aetherion.domain.MagicStateComponent
import ai.aetherion.domain.MaterialId
import ai.aetherion.domain.MaterialPartsComponent
import ai.aetherion.domain.PartId
import ai.aetherion.domain.Pounds
import ai.aetherion.domain.Rounds
import ai.aetherion.domain.WeaponComponent
import com.fasterxml.jackson.databind.JsonNode

internal fun encodeComponent(component: Component): Map<String, Any?> = when (component) {
    is WeaponComponent -> encodeWeapon(component)
    is EquippableComponent -> mapOf(
        "type" to "equippable",
        "slot" to component.slot.name,
        "handsRequired" to component.handsRequired.value,
        "equippedBy" to component.equippedBy?.raw,
    )
    is LightEmitterComponent -> mapOf(
        "type" to "light",
        "brightFt" to component.brightFt.value,
        "dimFt" to component.dimFt.value,
        "expiresAtRound" to component.expiresAtRound?.value,
    )
    is MagicStateComponent -> mapOf(
        "type" to "magic",
        "nature" to component.nature.name,
        "activeEffect" to component.activeEffect.name,
        "suppressed" to component.suppressed,
    )
    is MaterialPartsComponent -> mapOf(
        "type" to "materials",
        "parts" to component.parts.map { mapOf("part" to it.key.raw, "material" to it.value.raw) },
    )
    is ContainerComponent -> mapOf(
        "type" to "container",
        "capacityLb" to component.capacityLb.value,
        "containedEntityIds" to component.containedEntityIds.map { it.raw },
    )
    else -> encodeInteraction(component)
}

private fun encodeInteraction(component: Component): Map<String, Any?> = when (component) {
    is KeyComponent -> mapOf("type" to "key", "unlocksEntityId" to component.unlocksEntityId.raw)
    is ConsumableComponent -> mapOf("type" to "consumable", "useId" to component.useId.raw, "charges" to component.charges.value)
    else -> throw IllegalArgumentException("Unsupported stored component")
}

internal fun decodeComponent(row: JsonNode): Component = when (row.text("type")) {
    "weapon" -> decodeWeapon(row)
    "equippable" -> decodeEquipment(row)
    "light" -> decodeLight(row)
    "magic" -> decodeMagic(row)
    "materials" -> decodeMaterials(row)
    "container" -> decodeContainer(row)
    else -> decodeInteraction(row)
}

private fun decodeInteraction(row: JsonNode): Component = when (row.text("type")) {
    "key" -> {
        row.fieldsExactly("type", "unlocksEntityId")
        KeyComponent(EntityId(row.text("unlocksEntityId")))
    }
    "consumable" -> {
        row.fieldsExactly("type", "useId", "charges")
        ConsumableComponent(ItemUseId(row.text("useId")), Charges(row.integer("charges")))
    }
    else -> throw IllegalArgumentException("Unsupported stored component type")
}

private fun decodeEquipment(row: JsonNode): Component {
    row.fieldsExactly("type", "slot", "handsRequired", "equippedBy")
    return EquippableComponent(row.enum("slot"), Hands(row.integer("handsRequired")), row.optionalText("equippedBy")?.let(::ActorId))
}

private fun decodeLight(row: JsonNode): Component {
    row.fieldsExactly("type", "brightFt", "dimFt", "expiresAtRound")
    return LightEmitterComponent(
        Feet(row.integer("brightFt")),
        Feet(row.integer("dimFt")),
        row.optionalInt("expiresAtRound")?.let(::Rounds),
    )
}

private fun decodeMagic(row: JsonNode): Component {
    row.fieldsExactly("type", "nature", "activeEffect", "suppressed")
    return MagicStateComponent(row.enum("nature"), row.enum<ActiveMagicState>("activeEffect"), row.flag("suppressed"))
}

private fun decodeMaterials(row: JsonNode): Component {
    row.fieldsExactly("type", "parts")
    val parts = row.rows("parts").map {
        it.fieldsExactly("part", "material")
        PartId(it.text("part")) to MaterialId(it.text("material"))
    }
    require(parts.map { it.first }.distinct().size == parts.size)
    return MaterialPartsComponent(parts.toMap())
}

private fun decodeContainer(row: JsonNode): Component {
    row.fieldsExactly("type", "capacityLb", "containedEntityIds")
    val capacity = row.required("capacityLb").also { require(it.isNumber) }.doubleValue()
    return ContainerComponent(Pounds(capacity), row.rows("containedEntityIds").map { EntityId(it.text()) })
}
