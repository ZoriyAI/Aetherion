package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.AttackUse
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.GripMode
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.domain.WorldEntity

object WeaponGrip {
    fun versatile(weapon: WeaponComponent): Boolean = WeaponProperty.VERSATILE in weapon.properties &&
        weapon.versatileDamage != null &&
        weapon.handsRequired == GripMode.ONE_HANDED.hands &&
        !weapon.ranged

    internal fun valid(weapon: WeaponComponent, grip: EquippableComponent): Boolean = weapon.handsRequired == grip.handsRequired ||
        (
            versatile(weapon) &&
                grip.slot == EquipSlot.MAIN_HAND &&
                grip.equippedBy != null &&
                grip.handsRequired == GripMode.TWO_HANDED.hands
            )

    internal fun strike(item: WorldEntity, actor: ActorId, use: AttackUse): WeaponStrike? {
        val grip = item.get<EquippableComponent>() ?: return null
        val weapon = item.get<WeaponComponent>() ?: return null
        if (grip.equippedBy != actor || !valid(weapon, grip)) return null
        if (!usable(weapon, use)) return null
        val alternate = use == AttackUse.MELEE && versatile(weapon) && grip.handsRequired == GripMode.TWO_HANDED.hands
        return WeaponStrike(weapon.damageType, if (alternate) weapon.versatileDamage else weapon.damage, weapon.fixedDamage)
    }

    private fun usable(weapon: WeaponComponent, use: AttackUse) = when (use) {
        AttackUse.THROWN -> WeaponProperty.THROWN in weapon.properties
        AttackUse.MELEE -> !weapon.ranged
        AttackUse.RANGED -> weapon.ranged
    }
}
