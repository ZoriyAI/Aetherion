package ai.aetherion.rules

import ai.aetherion.domain.WeaponComponent
import ai.aetherion.domain.WorldEntity

/**
 * Weapon-pair prerequisite of Light (PHB 2024 p. 213), independent of equipment slots.
 * Stage 2 must also establish an own-turn Attack-action attack, later on the same turn,
 * the Bonus Action budget (or Nick's explicit substitution), per-turn usage and damage modifiers.
 * This predicate does not grant actions or implement Dual Wielder (PHB 2024 p. 203).
 */
object LightAdditionalAttackRule {
    fun hasEligibleWeaponPair(triggeringWeapon: WorldEntity, additionalWeapon: WorldEntity): Boolean {
        if (triggeringWeapon.id == additionalWeapon.id) return false
        val first = triggeringWeapon.get<WeaponComponent>() ?: return false
        val second = additionalWeapon.get<WeaponComponent>() ?: return false
        return first.light && second.light && first.handsRequired.value == 1 && second.handsRequired.value == 1
    }
}
