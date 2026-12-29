package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.RollKind
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.modifier
import ai.aetherion.domain.proficiencyBonus

/** Governing ability selected for a check; a [Skill]'s usual ability does not forbid an adjudicated alternative. */
enum class CheckAbility {
    STR,
    DEX,
    CON,
    INT,
    WIS,
    CHA,
    ;

    /** Selects the typed score without deriving its modifier; [AbilityScore.modifier] owns that arithmetic. */
    internal fun score(values: AbilityScores): AbilityScore = when (this) {
        STR -> values.strength
        DEX -> values.dexterity
        CON -> values.constitution
        INT -> values.intelligence
        WIS -> values.wisdom
        CHA -> values.charisma
    }
}

/** Stable skill identity and its ordinary ability, independent of translated or world-specific names. */
enum class Skill(val usual: CheckAbility) {
    ATHLETICS(CheckAbility.STR),
    ACROBATICS(CheckAbility.DEX),
    SLEIGHT_OF_HAND(CheckAbility.DEX),
    STEALTH(CheckAbility.DEX),
    ARCANA(CheckAbility.INT),
    HISTORY(CheckAbility.INT),
    INVESTIGATION(CheckAbility.INT),
    NATURE(CheckAbility.INT),
    RELIGION(CheckAbility.INT),
    ANIMAL_HANDLING(CheckAbility.WIS),
    INSIGHT(CheckAbility.WIS),
    MEDICINE(CheckAbility.WIS),
    PERCEPTION(CheckAbility.WIS),
    SURVIVAL(CheckAbility.WIS),
    DECEPTION(CheckAbility.CHA),
    INTIMIDATION(CheckAbility.CHA),
    PERFORMANCE(CheckAbility.CHA),
    PERSUASION(CheckAbility.CHA),
}

/** Number of proficiency bonuses used by a trained check; Jack of All Trades is handled separately by [HeroSkills]. */
enum class SkillTraining(internal val multiplier: Int) { UNTRAINED(0), PROFICIENT(1), EXPERTISE(2) }

/** Observation prerequisite supplied by the adjudicator; an unspecified sense never grants missing knowledge. */
enum class RequiredSense { SIGHT, HEARING, UNSPECIFIED }

/**
 * Skill snapshot from verified scores and training. Character level supplies proficiency through the domain numeric rule.
 * This policy computes bonuses and tests; it does not grant visibility, knowledge or action resources.
 */
class HeroSkills(
    val hero: ActorId,
    level: CharacterLevel,
    private val scores: AbilityScores,
    training: Map<Skill, SkillTraining>,
    private val jackOfAllTrades: Boolean = false,
) {
    private val ranks = training.toMap()
    private val proficiency = level.proficiencyBonus()

    /** Computes a bonus without rolling; applies expertise or half proficiency after the shared domain numeric conversions. */
    fun bonus(skill: Skill, ability: CheckAbility = skill.usual): Int {
        val score = ability.score(scores)
        val rank = ranks[skill] ?: SkillTraining.UNTRAINED
        val trainingBonus = if (rank == SkillTraining.UNTRAINED && jackOfAllTrades) proficiency / 2 else proficiency * rank.multiplier
        return score.modifier() + trainingBonus
    }

    /**
     * Checks the hero's ability to act and observe before passing a trusted [Effect.AbilityCheck] to [CombatEngine].
     * The caller owns action costs, target admission and situational modifiers; the injected engine owns sampled dice.
     */
    fun attempt(
        engine: CombatEngine,
        state: CombatState,
        turn: TurnId,
        skill: Skill,
        dc: DifficultyClass,
        ability: CheckAbility = skill.usual,
        sense: RequiredSense = RequiredSense.UNSPECIFIED,
        socialTarget: ActorId? = null,
        situational: List<Modifier> = emptyList(),
    ): CombatState {
        val actor = requireNotNull(state.fighters[hero])
        require(!actor.unableToAct && !actor.cannotObserve(sense))
        require(socialTarget != hero)
        val check = Effect.AbilityCheck(
            bonus(skill, ability),
            dc,
            social = socialTarget != null,
            situational = situational,
            ability = ability,
        )
        return engine.apply(state, Trigger(hero, socialTarget ?: hero, turn), check)
    }

    /**
     * Computes passive Perception without sampling dice; null means the required observation is impossible or automatically fails.
     * Variable bonus dice must already be resolved, so a passive score cannot silently consume a random face.
     */
    fun passivePerception(state: CombatState, sense: RequiredSense): Int? {
        val actor = requireNotNull(state.fighters[hero])
        if (actor.cannotObserve(sense)) return null
        val effects = actor.testModifiers(RollKind.ABILITY_CHECK) + state.abilityConditions(actor)
        if (Modifier.AutoFail in effects) return null
        require(effects.none { it is Modifier.BonusDie }) { "Resolve variable bonuses before computing a passive score" }
        val advantage = if (Modifier.Advantage in effects) 5 else 0
        val disadvantage = if (Modifier.Disadvantage in effects) 5 else 0
        val base = 10 + bonus(Skill.PERCEPTION) + advantage - disadvantage
        return effects.filterIsInstance<Modifier.Flat>().fold(base) { sum, mod -> Math.addExact(sum, mod.value) }
    }

    private fun Combatant.cannotObserve(sense: RequiredSense): Boolean {
        if (death.dead || Condition.UNCONSCIOUS in conditions) return true
        return when (sense) {
            RequiredSense.SIGHT -> Condition.BLINDED in conditions
            RequiredSense.HEARING -> Condition.DEAFENED in conditions
            RequiredSense.UNSPECIFIED -> false
        }
    }
}
