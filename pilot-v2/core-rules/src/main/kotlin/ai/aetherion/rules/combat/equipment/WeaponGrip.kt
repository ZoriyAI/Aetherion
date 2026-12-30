package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.AttackUse
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.GripMode
import ai.aetherion.domain.Hands
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponProfile
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.domain.WorldEntity

/**
 * Selects base weapon damage for both catalog facts and runtime components through [WeaponProfile].
 *
 * The same selection rule serves both paths. Attack bonuses, ability modifiers, critical hits and action payment
 * remain with the combat rules; this object does not grant an attack or mutate the weapon definition.
 */
object WeaponGrip {
    /** Requires the complete Versatile capability, including alternate dice and a one-handed melee base. */
    fun versatile(weapon: WeaponProfile) = WeaponProperty.VERSATILE in weapon.properties &&
        weapon.versatileDamage != null &&
        weapon.handsRequired == GripMode.ONE_HANDED.hands &&
        !weapon.ranged

    /**
     * Selects a melee strike after the caller has checked ownership and the actor's total hand occupancy.
     *
     * @throws IllegalArgumentException if the profile is ranged or the selected grip is incompatible.
     */
    fun melee(weapon: WeaponProfile, mode: GripMode): WeaponStrike {
        require(!weapon.ranged)
        require(mode.hands == weapon.handsRequired || versatile(weapon))
        return select(weapon, mode.hands, AttackUse.MELEE)
    }

    private fun select(weapon: WeaponProfile, hands: Hands, use: AttackUse): WeaponStrike =
        if (use == AttackUse.MELEE && hands == GripMode.TWO_HANDED.hands && versatile(weapon)) {
            WeaponStrike(weapon.damageType, weapon.versatileDamage, null)
        } else {
            WeaponStrike(weapon.damageType, weapon.damage, weapon.fixedDamage)
        }

    /** Checks this weapon's local grip compatibility; inventory-wide occupancy remains an equipment invariant. */
    internal fun valid(weapon: WeaponComponent, grip: EquippableComponent): Boolean = weapon.handsRequired == grip.handsRequired ||
        (
            versatile(weapon) &&
                grip.slot == EquipSlot.MAIN_HAND &&
                grip.equippedBy != null &&
                grip.handsRequired == GripMode.TWO_HANDED.hands
            )

    /**
     * Selects a strike from the equipped instance without modifying it or any sibling instance.
     * Returns null for missing components, another owner, an incompatible grip or an unsupported [AttackUse].
     */
    internal fun strike(item: WorldEntity, actor: ActorId, use: AttackUse): WeaponStrike? {
        val grip = item.get<EquippableComponent>() ?: return null
        val weapon = item.get<WeaponComponent>() ?: return null
        if (grip.equippedBy != actor || !valid(weapon, grip)) return null
        if (!usable(weapon, use)) return null
        return select(weapon, grip.handsRequired, use)
    }

    private fun usable(weapon: WeaponProfile, use: AttackUse) = when (use) {
        AttackUse.THROWN -> WeaponProperty.THROWN in weapon.properties
        AttackUse.MELEE -> !weapon.ranged
        AttackUse.RANGED -> weapon.ranged
    }
}
