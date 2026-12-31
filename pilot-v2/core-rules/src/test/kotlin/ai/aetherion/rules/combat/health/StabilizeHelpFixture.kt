package ai.aetherion.rules

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.AbilityScores
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel

/** Retained combat inputs share the real action and vitality owners; no named item or creature grants stabilization. */
internal object StabilizeHelpFixture {
    val helper = TimedMasteryFixture.first
    val target = TimedMasteryFixture.second
    val trigger = TimedMasteryFixture.trigger(helper, target)

    fun state(): CombatState {
        val base = DefensiveActionFixture.state()
        val fallen = base.fighters.getValue(target).changeHealth(HealthChange.Damage(20))
            .copy(death = DeathTrack(successes = 1, failures = 2))
        return base.replace(fallen).copy(lines = mapOf((helper to target) to TimedMasteryFixture.clear))
    }

    fun skills(rank: SkillTraining = SkillTraining.UNTRAINED): HeroSkills {
        val ten = AbilityScore(10)
        return HeroSkills(helper, CharacterLevel(5), AbilityScores(ten, ten, ten, ten, ten, ten), mapOf(Skill.MEDICINE to rank))
    }

    fun help(state: CombatState = state(), bonus: Int = 0, vararg faces: Int): CombatState =
        TimedMasteryFixture.engine(*faces).helpStabilize(state, trigger, bonus)

    fun recipient(state: CombatState) = state.fighters.getValue(target)
    fun action(state: CombatState) = state.fighters.getValue(helper).resources.getValue(Resource(Pool.ACTION)).left

    fun unit(state: CombatState, actor: ActorId, change: (Combatant) -> Combatant): CombatState =
        state.replace(change(state.fighters.getValue(actor)))
}
