package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.ModifierId

internal object InfluenceFixture {
    val hero = TimedMasteryFixture.first
    val npc = TimedMasteryFixture.target
    val other = TimedMasteryFixture.second
    val trigger = TimedMasteryFixture.trigger(hero, npc)

    fun state(): CombatState {
        val base = TimedMasteryFixture.state()
        val source = base.fighters.getValue(hero)
        val withAction = base.replace(source.copy(resources = source.resources + (Resource(Pool.ACTION) to Counter(1, 1))))
        return TimedMasteryFixture.start(withAction, hero)
    }

    fun skills(training: SkillTraining = SkillTraining.PROFICIENT, actor: ActorId = hero): HeroSkills {
        val ten = AbilityScore(10)
        val scores = AbilityScores(ten, ten, ten, ten, ten, AbilityScore(16))
        return HeroSkills(actor, CharacterLevel(5), scores, Skill.entries.associateWith { training })
    }

    fun influence(attitude: Attitude = Attitude.INDIFFERENT, intelligence: Int = 10, skill: Skill = Skill.PERSUASION) =
        Influence(Reception.HESITANT, attitude, skill, intelligence)

    fun condition(state: CombatState, actor: ActorId, condition: Condition): CombatState =
        RangedAttackFixture.condition(state, actor, condition)

    fun modifier(state: CombatState, modifier: Modifier): CombatState {
        val source = state.fighters.getValue(hero)
        return state.replace(source.copy(modifiers = source.modifiers + (ModifierId("influence-test") to modifier)))
    }

    fun resolve(state: CombatState = state(), influence: Influence = influence(), vararg faces: Int): CombatState =
        influence.resolve(TimedMasteryFixture.engine(*faces), state, trigger, skills())

    fun action(state: CombatState) = state.fighters.getValue(hero).resources.getValue(Resource(Pool.ACTION)).left
}
