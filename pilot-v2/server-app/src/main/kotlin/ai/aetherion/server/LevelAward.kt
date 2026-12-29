package ai.aetherion.server

import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.modifier
import ai.aetherion.rules.DicePort

/**
 * A persisted HP receipt owns its class-specific validation and defence change.
 * [apply] owns the shared [ActorRuntimeState] transition, so both earned levels preserve the same resource invariants.
 */
internal sealed interface LevelAward {
    val face: Int?
    val gain: Int

    /** Checks recorded values against [CharacterSheet] without rolling or requiring an unapplied receipt. */
    fun validate(sheet: CharacterSheet)

    /** Checks the source level separately from read-time validation of an already applied receipt. */
    fun checkTransition(sheet: CharacterSheet)

    fun defenseChange(sheet: CharacterSheet): Int

    /** Only awards granting an ability improvement change the ability-dependent resource limits. */
    fun improvedScores(before: AbilityScores): AbilityScores = before
}

/**
 * Applies to the pre-award [CharacterSheet] and matching living actor.
 * Equal HP increases preserve wounds and maximum-HP reductions; slots and class pools retain their spent balances.
 */
internal fun LevelAward.apply(sheet: CharacterSheet, actor: ActorRuntimeState): ActorRuntimeState {
    checkTransition(sheet)
    validate(sheet)
    require(actor.currentHp > 0 && !actor.death.dead)
    actor.toCombatant(sheet)
    return actor.copy(
        armorClass = actor.armorClass + defenseChange(sheet),
        currentHp = Math.addExact(actor.currentHp, gain),
        maxHp = Math.addExact(actor.maxHp, gain),
        availableHitDice = actor.availableHitDice + sheet.hitDie.value,
        slots = CharacterLevelSlots.advance(sheet, actor),
        resources = ClassResourceProgression.advance(actor, sheet, improvedScores(sheet.scores)),
    )
}

/** Shared HP authority for previews, new awards and receipt validation, including species and subclass grants. */
internal object LevelHitPoints {
    /** A null result is the fixed choice; only an explicit roll request consumes [DicePort]. */
    fun roll(sheet: CharacterSheet, requested: Boolean, dice: DicePort): Int? =
        if (requested) dice.roll(sheet.hitDie).also { require(it in 1..sheet.hitDie.value) } else null

    fun amount(sheet: CharacterSheet, face: Int?, subclass: HeroSubclass? = null): Int {
        require(face == null || face in 1..sheet.hitDie.value)
        val base = face ?: (sheet.hitDie.value / 2 + 1)
        val vitality = maxOf(1, base + sheet.initialScores.constitution.modifier()) + sheet.hpPerLevel
        return vitality + if (subclass == HeroSubclass.DRACONIC) 3 else 0
    }
}
