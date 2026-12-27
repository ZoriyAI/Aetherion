package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.AttackUse
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.EquipSlot
import ai.aetherion.domain.EquippableComponent
import ai.aetherion.domain.GripMode
import ai.aetherion.domain.Hands
import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WeaponFacts
import ai.aetherion.domain.WeaponProperty
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.domain.WorldEntity

object WeaponGrip {
    fun versatile(weapon: WeaponComponent) = versatile(weapon.properties, weapon.versatileDamage, weapon.handsRequired, weapon.ranged)

    fun versatile(weapon: WeaponFacts) = versatile(weapon.properties, weapon.versatileDamage, weapon.handsRequired, weapon.ranged)

    private fun versatile(properties: Set<WeaponProperty>, alternate: DamageDice?, minimum: Hands, ranged: Boolean) =
        WeaponProperty.VERSATILE in properties && alternate != null && minimum == GripMode.ONE_HANDED.hands && !ranged

    /** The caller has already checked ownership and hand occupancy for this attack. */
    fun melee(weapon: WeaponFacts, mode: GripMode): WeaponStrike {
        require(!weapon.ranged)
        require(mode.hands == weapon.handsRequired || versatile(weapon))
        val base = WeaponStrike(weapon.damageType, weapon.damage, weapon.fixedDamage)
        return select(base, weapon.versatileDamage?.takeIf { versatile(weapon) }, mode.hands, AttackUse.MELEE)
    }

    private fun select(base: WeaponStrike, alternate: DamageDice?, hands: Hands, use: AttackUse): WeaponStrike =
        if (use == AttackUse.MELEE && hands == GripMode.TWO_HANDED.hands && alternate != null) {
            WeaponStrike(base.type, alternate, null)
        } else {
            base
        }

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
        val base = WeaponStrike(weapon.damageType, weapon.damage, weapon.fixedDamage)
        return select(base, weapon.versatileDamage?.takeIf { versatile(weapon) }, grip.handsRequired, use)
    }

    private fun usable(weapon: WeaponComponent, use: AttackUse) = when (use) {
        AttackUse.THROWN -> WeaponProperty.THROWN in weapon.properties
        AttackUse.MELEE -> !weapon.ranged
        AttackUse.RANGED -> weapon.ranged
    }
}
