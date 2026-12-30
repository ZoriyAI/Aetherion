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
internal enum class CastingCost(val circle: Int, val timing: SpellCastTiming, val pool: Pool, val components: Set<SpellComponent>) {
    CANTRIP(0, SpellCastTiming.Action, Pool.ACTION, verbalSomatic),
    ACTION(1, SpellCastTiming.Action, Pool.ACTION, verbalSomatic),
    VERBAL_BONUS(1, SpellCastTiming.BonusAction, Pool.BONUS_ACTION, setOf(SpellComponent.V)),
    REACTION(1, SpellCastTiming.Reaction(null), Pool.REACTION, verbalSomatic),
}

private val verbalSomatic = setOf(SpellComponent.V, SpellComponent.S)

/** Closed effect family shared by target validation and casting dispatch; [CastingCost] owns payment metadata. */
internal sealed interface SpellResolution

/** Healing dice per paid slot circle; the executor owns rolling, ability modifiers and [CastingCost] payment. */
internal class Healing(val count: DiceCount, val sides: DieSides) : SpellResolution {
    /** Healing Word's SRD 5.2.1 upgrade adds the same two dice for each slot level above first. */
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
    /** Eldritch Blast adds independent attacks; the other admitted cantrips add dice to one damage roll. */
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

/** Magic Missile profile shared across slot levels; each dart adds [SpellDamage.bonus] to its force die. */
internal object DartVolley : SpellResolution {
    val damage = SpellDamage(DamageType.FORCE, DieSides(4), bonus = 1)

    /** Derives the dart count from the slot circle selected by the casting executor. */
    fun count(circle: SpellCircle): Int = circle.value + 2
}

/** Fire damage and Dexterity-save profile used by [HellishRebuke], which owns reaction orchestration. */
internal object DamageReaction : SpellResolution {
    val ability = SaveAbility.DEX
    private val damage = SpellDamage(DamageType.FIRE, DieSides(10))

    /** Scales reaction damage from the paid slot; this profile does not spend the slot itself. */
    fun strike(circle: SpellCircle) = damage.strike(circle.value + 1)
}

/** Checks remaining slots and the per-turn slot-spend guard; actual payment belongs to the combat engine. */
internal fun CampaignBattleFrame.canSpendSlot(hero: ActorId, circle: Int): Boolean {
    if (hero in state.slotCasters) return false
    val slot = state.fighters[hero]?.actor?.slots?.singleOrNull { it.circle.value == circle } ?: return false
    return slot.used.value < slot.max.value
}
