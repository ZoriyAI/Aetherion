package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.SpellCastTiming
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellComponent
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.Pool
import ai.aetherion.rules.SaveAbility
import ai.aetherion.rules.SpellRider

/**
 * Shared timing, action pool and component contract for [CampaignSpell] admission and execution.
 * A zero circle is a cantrip; a nonzero circle requires a slot as well as the declared action pool.
 */
internal class CastingCost(val circle: Int, val timing: SpellCastTiming, val components: Set<SpellComponent>) {
    val pool = when (timing) {
        SpellCastTiming.Action -> Pool.ACTION
        SpellCastTiming.BonusAction -> Pool.BONUS_ACTION
        is SpellCastTiming.Reaction -> Pool.REACTION
        else -> error("Unsupported campaign cast timing")
    }
}

/** Closed effect family shared by target validation and casting dispatch; [CastingCost] owns payment metadata. */
internal sealed interface SpellResolution

/** Healing dice per paid slot circle; the executor owns rolling, ability modifiers and [CastingCost] payment. */
internal class Healing(val count: DiceCount, val sides: DieSides) : SpellResolution {
    /** The slot upgrade adds the base dice for each slot level above first. */
    fun dice(circle: SpellCircle) = DiceCount(count.value * circle.value)
}

/** Shared damage profile; [strike] carries dice and type, while callers apply [bonus] separately where required. */
internal class SpellDamage(val type: DamageType, val sides: DieSides, val bonus: Int = 0) {
    /** Builds the shared weapon-strike representation without rolling dice or spending resources. */
    fun strike(count: Int = 1) = WeaponStrike(type, DamageDice(DiceCount(count), sides), null)
}

/** Only ranged attacks check for nearby observers. Touch is a range, not a roll modifier. */
internal enum class SpellAttackMode { RANGED, MELEE }

/** Attack-roll resolution using [SpellDamage]; hit checks and damage application remain engine operations. */
internal class SpellAttack(
    val damage: SpellDamage,
    val upgrade: CantripUpgrade = CantripUpgrade.DAMAGE,
    val mode: SpellAttackMode = SpellAttackMode.RANGED,
    val rider: SpellRider? = null,
) : SpellResolution {
    /** Independent attacks scale separately from single-roll damage. */
    fun attacks(level: CharacterLevel): Int = if (upgrade == CantripUpgrade.BEAMS) upgrade.count(level) else 1

    /** Each beam remains one die before the shared combat engine applies a critical hit. */
    fun dice(level: CharacterLevel): Int = if (upgrade == CantripUpgrade.DAMAGE) upgrade.count(level) else 1
}

/** SRD 5.2.1 cantrip upgrades depend on character level, independently of slot circle or casting ability. */
internal enum class CantripUpgrade {
    DAMAGE,
    BEAMS,
    ;

    /** Common published upgrade thresholds; callers decide whether the count means dice or separate attacks. */
    fun count(level: CharacterLevel): Int = 1 + listOf(5, 11, 17).count { level.value >= it }
}

/** Unrolled remainder of an already-paid spell; [CampaignCasting] revalidates every freely selected next target. */
internal data class PendingSpellBeams(val caster: ActorId, val spell: CampaignSpell, val remaining: Int) {
    init {
        require((spell.resolution as? SpellAttack)?.upgrade == CantripUpgrade.BEAMS && remaining in 1..3)
    }
}

/** Saving-throw resolution whose successful save prevents damage; [ability] identifies the defender's save. */
internal class SaveForNone(val ability: SaveAbility, val damage: SpellDamage) : SpellResolution

/** One extra dart for each circle above the base slot. */
internal class DartVolley(val damage: SpellDamage, private val baseCount: Int) : SpellResolution {
    fun count(circle: SpellCircle): Int = baseCount + circle.value - 1
}

/** Damage and saving throw for an on-hit reaction. Payment belongs to [CampaignDamageReaction]. */
internal class DamageReaction(val ability: SaveAbility, private val damage: SpellDamage, private val baseCount: Int) : SpellResolution {
    fun strike(circle: SpellCircle) = damage.strike(baseCount + circle.value - 1)
}

/** Checks remaining slots and the per-turn slot-spend guard; actual payment belongs to the combat engine. */
internal fun CampaignBattleFrame.canSpendSlot(hero: ActorId, circle: Int): Boolean {
    if (hero in state.slotCasters) return false
    val slot = state.fighters[hero]?.actor?.slots?.singleOrNull { it.circle.value == circle } ?: return false
    return slot.used.value < slot.max.value
}
