package ai.aetherion.rules

import ai.aetherion.domain.ActiveMagicState
import ai.aetherion.domain.Component
import ai.aetherion.domain.ConsumableComponent
import ai.aetherion.domain.ContainerComponent
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.Feet
import ai.aetherion.domain.KeyComponent
import ai.aetherion.domain.LightEmitterComponent
import ai.aetherion.domain.MagicNature
import ai.aetherion.domain.MagicStateComponent
import ai.aetherion.domain.MaterialPartsComponent
import ai.aetherion.domain.WeaponComponent

/** Pure mechanical guardrails, also enforced when the caller bypasses JSON. */
object AiRecipeValidator {
    enum class Rejection {
        EMPTY_COMPONENTS,
        TOO_MANY_COMPONENTS,
        DUPLICATE_COMPONENT,
        UNSUPPORTED_COMPONENT,
        WEAPON_DICE_OUT_OF_TIER_BOUNDS,
        INVALID_WEAPON_DIE_SIDES,
        INVALID_WEAPON_HANDS,
        INVALID_WEAPON_DAMAGE,
        INVALID_EQUIPPABLE_HANDS,
        INCONSISTENT_WEAPON_EQUIPMENT,
        INVALID_EQUIPMENT_SLOT,
        INVALID_WEAPON_RANGE,
        LIGHT_RADIUS_OUT_OF_BOUNDS,
        ACTIVE_MAGIC_FORBIDDEN,
        STATIC_TEMPLATE_DYNAMIC_STATE,
        NONMAGICAL_ACTIVE_STATE,
        INVALID_CONTAINER,
        INVALID_MATERIAL_PARTS,
        INVALID_CONSUMABLE,
    }

    data class ValidationResult(val errors: List<Rejection>) {
        val valid: Boolean get() = errors.isEmpty()
    }

    fun validate(components: List<Component>, isStaticTemplate: Boolean, maxTierDice: DiceCount = DiceCount(2)): ValidationResult {
        val errors = mutableListOf<Rejection>()
        if (components.isEmpty()) errors += Rejection.EMPTY_COMPONENTS
        if (components.size > 12) errors += Rejection.TOO_MANY_COMPONENTS
        if (components.map { it::class }.distinct().size != components.size) errors += Rejection.DUPLICATE_COMPONENT
        components.forEach { errors += validateComponent(it, isStaticTemplate, maxTierDice) }
        val weapon = components.filterIsInstance<WeaponComponent>().singleOrNull()
        val equip = components.filterIsInstance<EquippableComponent>().singleOrNull()
        if (weapon != null && equip != null) errors += validateEquipment(weapon, equip)
        return ValidationResult(errors.distinct())
    }

    private fun validateComponent(component: Component, static: Boolean, tier: DiceCount): List<Rejection> = when (component) {
        is WeaponComponent -> validateWeapon(component, tier)
        is EquippableComponent -> validateEquippable(component, static)
        is LightEmitterComponent -> validateLight(component, static)
        is MagicStateComponent -> validateMagic(component, static)
        else -> validateUtilityComponent(component, static)
    }

    private fun validateUtilityComponent(component: Component, static: Boolean): List<Rejection> = when (component) {
        is ContainerComponent -> validateContainer(component, static)
        is MaterialPartsComponent -> validateParts(component)
        is ConsumableComponent -> validateConsumable(component)
        is KeyComponent -> emptyList()
        else -> listOf(Rejection.UNSUPPORTED_COMPONENT)
    }

    private fun validateConsumable(component: ConsumableComponent): List<Rejection> =
        if (component.charges.value in 0..100) emptyList() else listOf(Rejection.INVALID_CONSUMABLE)

    private fun validateParts(component: MaterialPartsComponent): List<Rejection> =
        if (component.parts.size in 1..64) emptyList() else listOf(Rejection.INVALID_MATERIAL_PARTS)

    private fun validateWeapon(weapon: WeaponComponent, tier: DiceCount): List<Rejection> = buildList {
        weapon.damage?.let { addAll(validateWeaponDice(it, tier)) }
        if (weapon.fixedDamage != null && weapon.fixedDamage !in 1..tier.value) add(Rejection.INVALID_WEAPON_DAMAGE)
        weapon.versatileDamage?.let { alternate ->
            if (invalidAlternateDamage(alternate, tier)) add(Rejection.INVALID_WEAPON_DAMAGE)
        }
        if (weapon.handsRequired.value !in 1..2) add(Rejection.INVALID_WEAPON_HANDS)
        validateWeaponRange(weapon.normalRangeFt, weapon.longRangeFt)?.let(::add)
    }

    fun validateWeaponRange(normal: Feet, long: Feet): Rejection? =
        if (normal.value <= 0 || long.value < normal.value) Rejection.INVALID_WEAPON_RANGE else null

    private fun validateEquippable(equip: EquippableComponent, static: Boolean): List<Rejection> = buildList {
        if (equip.handsRequired.value !in 0..2) add(Rejection.INVALID_EQUIPPABLE_HANDS)
        val validGrip = when (equip.slot) {
            EquipSlot.MAIN_HAND -> equip.handsRequired.value in 1..2
            EquipSlot.OFF_HAND -> equip.handsRequired.value == 1
            else -> equip.handsRequired.value == 0
        }
        if (!validGrip) add(Rejection.INVALID_EQUIPMENT_SLOT)
        if (static && equip.equippedBy != null) add(Rejection.STATIC_TEMPLATE_DYNAMIC_STATE)
    }

    private fun validateEquipment(weapon: WeaponComponent, equip: EquippableComponent): List<Rejection> =
        if (weapon.handsRequired != equip.handsRequired ||
            equip.slot !in setOf(EquipSlot.MAIN_HAND, EquipSlot.OFF_HAND) ||
            (equip.slot == EquipSlot.OFF_HAND && weapon.handsRequired.value != 1)
        ) {
            listOf(Rejection.INCONSISTENT_WEAPON_EQUIPMENT)
        } else {
            emptyList()
        }

    private fun validateLight(light: LightEmitterComponent, static: Boolean): List<Rejection> = buildList {
        if (light.brightFt.value !in 0..120 || light.dimFt.value !in 0..120) add(Rejection.LIGHT_RADIUS_OUT_OF_BOUNDS)
        if (static && light.expiresAtRound != null) add(Rejection.STATIC_TEMPLATE_DYNAMIC_STATE)
    }

    private fun validateMagic(magic: MagicStateComponent, static: Boolean): List<Rejection> = buildList {
        if (magic.activeEffect == ActiveMagicState.ACTIVE) add(Rejection.ACTIVE_MAGIC_FORBIDDEN)
        if (static && magic.suppressed) add(Rejection.STATIC_TEMPLATE_DYNAMIC_STATE)
        if (magic.activeEffect == ActiveMagicState.ACTIVE && magic.nature == MagicNature.CONFIRMED_NO) {
            add(Rejection.NONMAGICAL_ACTIVE_STATE)
        }
    }

    private fun validateContainer(container: ContainerComponent, static: Boolean): List<Rejection> = buildList {
        if (!container.capacityLb.value.isFinite() ||
            container.capacityLb.value < 0.0 ||
            container.capacityLb.value > 10_000.0 ||
            container.containedEntityIds.size > 256 ||
            container.containedEntityIds.distinct().size != container.containedEntityIds.size
        ) {
            add(Rejection.INVALID_CONTAINER)
        }
        if (static && container.containedEntityIds.isNotEmpty()) add(Rejection.STATIC_TEMPLATE_DYNAMIC_STATE)
    }
}

private fun validateWeaponDice(damage: DamageDice, tier: DiceCount): List<AiRecipeValidator.Rejection> = buildList {
    if (damage.count.value !in 1..tier.value) add(AiRecipeValidator.Rejection.WEAPON_DICE_OUT_OF_TIER_BOUNDS)
    if (damage.sides.value !in setOf(1, 4, 6, 8, 10, 12) || (damage.sides.value == 1 && damage.count.value != 1)) {
        add(AiRecipeValidator.Rejection.INVALID_WEAPON_DIE_SIDES)
    }
}

private fun invalidAlternateDamage(damage: DamageDice, tier: DiceCount): Boolean =
    damage.count.value !in 1..tier.value || damage.sides.value !in setOf(4, 6, 8, 10, 12)
