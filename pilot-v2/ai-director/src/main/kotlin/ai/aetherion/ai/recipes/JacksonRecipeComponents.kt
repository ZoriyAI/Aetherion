package ai.aetherion.ai

import ai.aetherion.domain.ActiveMagicState
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Charges
import ai.aetherion.domain.Component
import ai.aetherion.domain.ConsumableComponent
import ai.aetherion.domain.ContainerComponent
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.EntityId
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Hands
import ai.aetherion.domain.ItemUseId
import ai.aetherion.domain.KeyComponent
import ai.aetherion.domain.LightEmitterComponent
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MagicStateComponent
import ai.aetherion.domain.MaterialId
import ai.aetherion.domain.MaterialPartsComponent
import ai.aetherion.domain.PartId
import ai.aetherion.domain.Pounds
import ai.aetherion.domain.Rounds
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponId
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponProperty
import com.fasterxml.jackson.databind.JsonNode

/** Maps only a schema-validated tree; no parsing, guessing or scalar coercion. */
internal class JacksonRecipeComponents {
    fun component(node: JsonNode): Component = when (node.required("type").textValue()) {
        "WeaponComponent" -> weapon(node)
        "EquippableComponent" -> equippable(node)
        "LightEmitterComponent" -> light(node)
        "MagicStateComponent" -> magic(node)
        "MaterialPartsComponent" -> parts(node)
        "ContainerComponent" -> container(node)
        else -> utilityComponent(node)
    }

    private fun utilityComponent(node: JsonNode): Component = when (node.required("type").textValue()) {
        "KeyComponent" -> KeyComponent(EntityId(node.required("unlocksEntityId").textValue()))
        "ConsumableComponent" -> consumable(node)
        else -> error("Schema admitted an unsupported component type")
    }

    private fun equippable(node: JsonNode): EquippableComponent = EquippableComponent(
        EquipSlot.valueOf(node.required("slot").textValue()),
        Hands(node.int("handsRequired", 0)),
        node.optionalText("equippedBy")?.let(::ActorId),
    )

    private fun light(node: JsonNode): LightEmitterComponent = LightEmitterComponent(
        Feet(node.required("brightFt").intValue()),
        Feet(node.required("dimFt").intValue()),
        node.get("expiresAtRound")?.takeUnless { it.isNull }?.let { Rounds(it.intValue()) },
    )

    private fun magic(node: JsonNode): MagicStateComponent = MagicStateComponent(
        MagicNature.valueOf(node.required("nature").textValue()),
        ActiveMagicState.valueOf(node.required("activeEffect").textValue()),
        node.bool("suppressed"),
    )

    private fun parts(node: JsonNode): MaterialPartsComponent = MaterialPartsComponent(
        node.required("parts").fields().asSequence().associate { PartId(it.key) to MaterialId(it.value.textValue()) },
    )

    private fun container(node: JsonNode): ContainerComponent = ContainerComponent(
        Pounds(node.required("capacityLb").doubleValue()),
        node.get("containedEntityIds")?.map { EntityId(it.textValue()) } ?: emptyList(),
    )

    private fun consumable(node: JsonNode): ConsumableComponent = ConsumableComponent(
        ItemUseId(node.required("useId").textValue()),
        Charges(node.required("charges").intValue()),
    )

    fun skin(node: JsonNode): DiegeticSkin = DiegeticSkin(
        node.required("nameRu").textValue(),
        node.required("nameEn").textValue(),
        node.required("descriptionRu").textValue(),
        node.required("descriptionEn").textValue(),
        node.optionalText("modelGlb"),
        node.optionalText("worldStyle"),
    )

    private fun weapon(node: JsonNode): WeaponComponent = WeaponComponent(
        WeaponId(node.required("weaponId").textValue()), node.optionalInt("diceCount")?.let(::DiceCount),
        node.optionalInt("diceSides")?.let(::DieSides), DamageType.valueOf(node.required("damageType").textValue()),
        Hands(node.required("handsRequired").intValue()), node.optionalText("mastery")?.let(WeaponMastery::valueOf),
        node.bool("ranged"), node.bool("finesse"), node.bool("light"),
        Feet(node.int("normalRangeFt", 5)), Feet(node.int("longRangeFt", node.int("normalRangeFt", 5))),
        node.get("properties")?.map { WeaponProperty.valueOf(it.textValue()) }?.toSet() ?: emptySet(),
        node.get("versatileDamage")?.takeUnless { it.isNull }?.let {
            DamageDice(DiceCount(it.required("count").intValue()), DieSides(it.required("sides").intValue()))
        },
        node.optionalInt("fixedDamage"), node.optionalInt("thrownRangeFt")?.let(::Feet),
        (node.optionalInt("longThrownRangeFt") ?: node.optionalInt("thrownRangeFt"))?.let(::Feet),
    )
}

internal fun JsonNode.optionalText(field: String): String? = get(field)?.takeUnless { it.isNull }?.textValue()
private fun JsonNode.int(field: String, default: Int): Int = get(field)?.intValue() ?: default
private fun JsonNode.bool(field: String): Boolean = get(field)?.booleanValue() ?: false

private fun JsonNode.optionalInt(field: String): Int? = get(field)?.takeUnless { it.isNull }?.intValue()
