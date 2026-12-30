package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.RollKind

/** Injected face source shared by live rolls and deterministic replay; this interface does not own roll eligibility. */
fun interface DicePort {
    /** Returns a face for the requested die; consumers use [checked] to reject values outside that die's range. */
    fun roll(sides: DieSides): Int
}

/** Samples once and validates the supplied face, preserving the same boundary for live and replay sources. */
internal fun DicePort.checked(sides: DieSides): Int = roll(sides).also { require(it in 1..sides.value) }

/** Adjudicated numeric effects. The caller determines applicability before [CombatRolls] or [DamageRules] consumes them. */
sealed interface Modifier {
    data object AutoFail : Modifier

    /** Upgrades a hit to critical damage; unlike a natural critical, it does not itself defeat the target's armor. */
    data object CriticalOnHit : Modifier
    data object Advantage : Modifier
    data object ConcentrationAdvantage : Modifier
    data object Disadvantage : Modifier
    data class Flat(val value: Int) : Modifier
    data class BonusDie(val sides: DieSides) : Modifier
    data class AcOverride(val value: Int) : Modifier
    data class AcBonus(val value: Int) : Modifier
    data class Immune(val type: DamageType) : Modifier
    data class Resistance(val type: DamageType) : Modifier
    data class Vulnerability(val type: DamageType) : Modifier
    data class Reduction(val amount: Int) : Modifier {
        init {
            require(amount >= 0)
        }
    }
    data class Threshold(val minimum: Int) : Modifier {
        init {
            require(minimum >= 0)
        }
    }
}

/**
 * A transient resolved test tied to [trigger]; attack damage consumes it through [HealthEffects].
 *
 * @property natural Selected d20 face, or null when automatic failure prevented any dice from being sampled.
 * @property critical Whether a successful attack uses critical damage dice, including critical-on-hit conditions.
 * @property automaticHit Natural-roll provenance retained by [attackHits] across later armor reactions.
 */
data class TestResult(
    val trigger: Trigger,
    val kind: RollKind,
    val natural: Int?,
    val total: Int?,
    val targetNumber: Int?,
    val success: Boolean,
    val critical: Boolean = false,
    val advantage: Boolean = false,
    val automaticFailure: Boolean = false,
    val disadvantage: Boolean = false,
    val automaticHit: Boolean = false,
    /** Committed physical attack provenance survives a defensive reaction or an intervening bonus roll. */
    val physicalAbility: CheckAbility? = null,
)

/** Resolves already-admitted test inputs with one injected [DicePort]; no class eligibility or action costs are inferred here. */
internal class CombatRolls(private val dice: DicePort) {
    /**
     * Resolves a d20 test, drawing nothing for [Modifier.AutoFail]. Only ability checks may omit [against].
     * [criticalMinimum] is a trusted attack threshold from [FighterChampion], ignored for other test kinds.
     * Advantage and disadvantage cancel before face selection; bonus dice are sampled after the selected d20.
     */
    fun test(
        trigger: Trigger,
        kind: RollKind,
        bonus: Int,
        against: Int?,
        roller: Combatant,
        situational: List<Modifier> = emptyList(),
        criticalMinimum: Int = 20,
    ): TestResult {
        require(criticalMinimum in 2..20)
        require(against != null || kind == RollKind.ABILITY_CHECK)
        val effects = roller.testModifiers(kind) + situational
        if (Modifier.AutoFail in effects) {
            return TestResult(trigger, kind, null, null, against, false, automaticFailure = true)
        }
        val (face, total) = score(effects, bonus)
        val attack = kind == RollKind.ATTACK
        val automaticHit = attack && face >= criticalMinimum
        val hit = succeeds(attack, face, total, against, automaticHit)
        return TestResult(
            trigger,
            kind,
            face,
            total,
            against,
            hit,
            attack && hit && (automaticHit || Modifier.CriticalOnHit in effects),
            Modifier.Advantage in effects && Modifier.Disadvantage !in effects,
            disadvantage = Modifier.Disadvantage in effects && Modifier.Advantage !in effects,
            automaticHit = automaticHit,
        )
    }

    /** Samples an initiative-style score without success or automatic-failure processing; returns selected face and total. */
    fun score(effects: List<Modifier>, bonus: Int): Pair<Int, Int> {
        val face = d20(Modifier.Advantage in effects, Modifier.Disadvantage in effects)
        return face to total(effects, face, bonus)
    }

    private fun succeeds(attack: Boolean, face: Int, total: Int, against: Int?, automaticHit: Boolean) = when {
        attack && face == 1 -> false
        automaticHit -> true
        else -> against == null || total >= against
    }

    private fun total(effects: List<Modifier>, face: Int, bonus: Int) = effects.fold(Math.addExact(face, bonus)) { value, mod ->
        Math.addExact(
            value,
            when (mod) {
                is Modifier.Flat -> mod.value
                is Modifier.BonusDie -> dice.checked(mod.sides)
                else -> 0
            },
        )
    }

    private fun d20(advantage: Boolean, disadvantage: Boolean): Int {
        val first = dice.checked(DieSides(20))
        if (advantage == disadvantage) return first
        val second = dice.checked(DieSides(20))
        return if (advantage) maxOf(first, second) else minOf(first, second)
    }
}

/** Combines the highest active override with armor bonuses; transformed bodies supply [Combatant.effectiveAc]. */
internal fun Combatant.armor(): Int {
    val values = modifiers.values
    val base = values.filterIsInstance<Modifier.AcOverride>().maxOfOrNull { it.value } ?: effectiveAc.value
    return values.filterIsInstance<Modifier.AcBonus>().fold(base) { value, mod -> Math.addExact(value, mod.value) }
}
