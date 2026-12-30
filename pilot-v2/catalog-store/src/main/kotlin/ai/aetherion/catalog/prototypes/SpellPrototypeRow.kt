package ai.aetherion.catalog

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.SpellCastTiming
import ai.aetherion.domain.SpellClass
import ai.aetherion.domain.SpellComponent
import ai.aetherion.domain.SpellRange
import ai.aetherion.domain.SpellSchool

/**
 * One approved database composition. The library owns ingredients; campaign executors own rolling and payment.
 * Grouped immutable rows keep reference identity, casting admission and effects independently inspectable.
 */
class SpellPrototypeRow internal constructor(
    private val header: PrototypeHeader,
    private val casting: PrototypeCasting,
    private val effect: PrototypeEffect,
) {
    init {
        effect.validateCasting(casting)
    }

    val id: String get() = header.id
    val orderKey: String get() = header.orderKey
    val version: Int get() = header.version
    val school: SpellSchool get() = header.school
    val range: SpellRange get() = header.range
    val classes: Set<SpellClass> get() = header.classes
    val components: Set<SpellComponent> get() = casting.components
    val circle: Int get() = casting.circle
    val timing: SpellCastTiming get() = casting.timing
    val family: String get() = effect.family
    val dice: Int get() = effect.roll.dice
    val sides: Int get() = effect.roll.sides
    val bonus: Int get() = effect.roll.bonus
    val damage: DamageType? get() = effect.roll.damage
    val mode: String? get() = effect.attack.mode
    val upgrade: String? get() = effect.attack.upgrade
    val save: String? get() = effect.save
    val rider: String? get() = effect.attack.rider
}

/** Stable protocol/reference identity and catalog admission facts, without world presentation. */
internal data class PrototypeHeader(
    val id: String,
    val orderKey: String,
    val version: Int,
    val school: SpellSchool,
    val range: SpellRange,
    val classes: Set<SpellClass>,
)

/** Shared database casting profile. Effects never infer admission from a name or translated label. */
internal data class PrototypeCasting(val circle: Int, val timing: SpellCastTiming, val components: Set<SpellComponent>)

/** A reusable roll and optional damage type; healing deliberately has no damage type. */
internal data class PrototypeRoll(val dice: Int, val sides: Int, val bonus: Int, val damage: DamageType?)

/** Optional attack behavior refers to the executor's closed component codes, never a specific spell ID. */
internal data class PrototypeAttack(val mode: String?, val upgrade: String?, val rider: String?)

/** Complete composition consumed by the common effect interpreter; missing or conflicting ingredients fail closed. */
internal data class PrototypeEffect(val family: String, val roll: PrototypeRoll, val attack: PrototypeAttack, val save: String?) {
    /** Rejects unsupported v1 cross-component combinations before an interpreter can spend resources. */
    fun validateCasting(casting: PrototypeCasting) {
        val cantrip = family in setOf("ATTACK", "SAVE_NONE")
        require(casting.circle == if (cantrip) 0 else 1)
        require(!cantrip || casting.timing == SpellCastTiming.Action)
        require(!cantrip || roll.dice == 1)
        require(family == "VOLLEY" || roll.bonus == 0)
        when (family) {
            "HEAL" -> require(casting.timing in setOf(SpellCastTiming.Action, SpellCastTiming.BonusAction))
            "VOLLEY" -> require(casting.timing == SpellCastTiming.Action)
            "RETALIATE" -> require(casting.timing == SpellCastTiming.Reaction(null))
        }
    }

    init {
        require(roll.dice > 0 && roll.sides in setOf(4, 6, 8, 10, 12))
        require(family in setOf("HEAL", "ATTACK", "SAVE_NONE", "VOLLEY", "RETALIATE"))
        require((family == "HEAL") == (roll.damage == null))
        require((family == "ATTACK") == (attack.mode != null && attack.upgrade != null))
        require(family == "ATTACK" || (attack.mode == null && attack.upgrade == null && attack.rider == null))
        require(attack.mode == null || attack.mode in setOf("MELEE", "RANGED"))
        require(attack.upgrade == null || attack.upgrade in setOf("BEAMS", "DAMAGE"))
        require(attack.rider == null || attack.rider in setOf("SLOW_10", "NO_OPPORTUNITY"))
        require(if (family in setOf("SAVE_NONE", "RETALIATE")) save == "DEX" else save == null)
    }
}
