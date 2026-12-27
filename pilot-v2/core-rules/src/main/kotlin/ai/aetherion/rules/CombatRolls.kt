package ai.aetherion.rules

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.RollKind

fun interface DicePort {
    fun roll(sides: DieSides): Int
}

internal fun DicePort.checked(sides: DieSides): Int = roll(sides).also { require(it in 1..sides.value) }

sealed interface Modifier {
    data object AutoFail : Modifier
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
)

/** Modifiers supplied by the server after applicability checks for this test. */
internal class CombatRolls(private val dice: DicePort) {
    fun test(
        trigger: Trigger,
        kind: RollKind,
        bonus: Int,
        against: Int?,
        roller: Combatant,
        situational: List<Modifier> = emptyList(),
    ): TestResult {
        require(against != null || kind == RollKind.ABILITY_CHECK)
        val effects = roller.testModifiers(kind) + situational
        if (Modifier.AutoFail in effects) {
            return TestResult(trigger, kind, null, null, against, false, automaticFailure = true)
        }
        val (face, total) = score(effects, bonus)
        val attack = kind == RollKind.ATTACK
        val hit = succeeds(attack, face, total, against)
        return TestResult(
            trigger,
            kind,
            face,
            total,
            against,
            hit,
            isCritical(attack, hit, face, effects),
            Modifier.Advantage in effects && Modifier.Disadvantage !in effects,
            disadvantage = Modifier.Disadvantage in effects && Modifier.Advantage !in effects,
        )
    }

    fun score(effects: List<Modifier>, bonus: Int): Pair<Int, Int> {
        val face = d20(Modifier.Advantage in effects, Modifier.Disadvantage in effects)
        return face to total(effects, face, bonus)
    }

    private fun succeeds(attack: Boolean, face: Int, total: Int, against: Int?) = when {
        attack && face == 1 -> false
        attack && face == 20 -> true
        else -> against == null || total >= against
    }

    private fun isCritical(attack: Boolean, hit: Boolean, face: Int, effects: List<Modifier>) =
        attack && hit && (face == 20 || Modifier.CriticalOnHit in effects)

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

internal fun Combatant.armor(): Int {
    val values = modifiers.values
    val base = values.filterIsInstance<Modifier.AcOverride>().maxOfOrNull { it.value } ?: effectiveAc.value
    return values.filterIsInstance<Modifier.AcBonus>().fold(base) { value, mod -> Math.addExact(value, mod.value) }
}
