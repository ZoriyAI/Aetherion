package ai.aetherion.rules

/** SRD 5.2.1 p88: transform the damage value after recording and validating the actual die face. */
enum class DamageDiceRule {
    AS_ROLLED,
    GREAT_WEAPON_FIGHTING,
    ;

    internal fun value(face: Int): Int = when (this) {
        AS_ROLLED -> face
        GREAT_WEAPON_FIGHTING -> face.coerceAtLeast(3)
    }
}
