package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.DifficultyClass

enum class Reception { WILLING, UNWILLING, HESITANT }
enum class Attitude { FRIENDLY, INDIFFERENT, HOSTILE }

/** Trusted GM adjudication of a request; the caller establishes comprehension and NPC identity. */
data class Influence(val reception: Reception, val attitude: Attitude, val skill: Skill, val intelligence: Int) {
    init {
        require(skill in influenceSkills && intelligence in 1..30)
    }

    fun resolve(engine: CombatEngine, state: CombatState, trigger: Trigger, skills: HeroSkills): CombatState {
        require(skills.hero == trigger.source && canInfluence(state, trigger.source, trigger.target))
        val paid = engine.apply(
            state,
            trigger.copy(target = trigger.source),
            Effect.SpendResource(Resource(Pool.ACTION)),
        ).copy(test = null, impact = null)
        if (reception != Reception.HESITANT) return paid
        return skills.attempt(
            engine,
            paid,
            trigger.turn,
            skill,
            DifficultyClass(maxOf(15, intelligence)),
            ability = CheckAbility.CHA,
            socialTarget = trigger.target,
            situational = when (attitude) {
                Attitude.FRIENDLY -> listOf(Modifier.Advantage)
                Attitude.INDIFFERENT -> emptyList()
                Attitude.HOSTILE -> listOf(Modifier.Disadvantage)
            },
        )
    }
}

/** Availability for this spoken, own-turn action. No resources, dice, or state are changed. */
fun canInfluence(state: CombatState, source: ActorId, target: ActorId): Boolean {
    if (source == target || state.window != null || state.awaitingConcentration != null) return false
    if (state.timedMasteries.current != source) return false
    val speaker = state.fighters[source] ?: return false
    val listener = state.fighters[target] ?: return false
    return speaker.availableToSpeak() && listener.availableToHear()
}

private fun Combatant.availableToSpeak() = !death.dead && !unableToAct && (resources[Resource(Pool.ACTION)]?.left ?: 0) > 0

private fun Combatant.availableToHear() = !death.dead && !unableToAct && Condition.DEAFENED !in conditions

private val influenceSkills = setOf(Skill.DECEPTION, Skill.INTIMIDATION, Skill.PERFORMANCE, Skill.PERSUASION)
