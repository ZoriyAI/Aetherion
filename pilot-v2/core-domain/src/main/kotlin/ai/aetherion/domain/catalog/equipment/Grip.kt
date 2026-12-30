package ai.aetherion.domain

/** Occupancy belongs to this equipped instance, not to its catalog minimum. */
enum class GripMode(val hands: Hands) { ONE_HANDED(Hands(1)), TWO_HANDED(Hands(2)) }

enum class AttackUse { MELEE, THROWN, RANGED }

data class WeaponStrike(val type: DamageType, val dice: DamageDice?, val fixed: Int?) {
    init {
        require((dice == null) != (fixed == null))
    }
}
