package ai.aetherion.server

import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Effect
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.InitiativeRoll
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.TurnOrder
import ai.aetherion.rules.applyTimedMastery

/** Builds a downed hero through damage and the real adapter turn transition, never an invented movement allowance. */
internal abstract class DeathSaveMovementFixture : CombatFixture() {
    protected val profile = CampaignBattleProfile(catalog)
    protected val sheet = characterInput(ClassBasis.FIGHTER).copy(
        strength = 10,
        dexterity = 10,
        armor = null,
        shield = false,
    ).build(TrialHero("p1", "Hero", ClassBasis.FIGHTER, "Open ground"))
    protected val armored = characterInput(ClassBasis.FIGHTER).copy(
        strength = 10,
        dexterity = 10,
        armor = HeroArmor.CHAIN_MAIL,
        shield = false,
    ).build(TrialHero("p1", "Hero", ClassBasis.FIGHTER, "Open ground"))
    private val noDice = DicePort { error("Turn transition must not roll") }

    protected fun turns(hero: CharacterSheet) = PartyTurns(mapOf(hero.hero to hero), mapOf(hero.hero to 30), profile)

    protected fun reducer(hero: CharacterSheet) = CampaignBattleReducer(hero, profile, 30, engine, noDice)

    /** Slow belongs to the NPC's active turn, so it survives the subsequent hero turn and saving throw. */
    protected fun fallen(
        party: Boolean,
        hero: CharacterSheet = sheet,
        conditions: Set<Condition> = emptySet(),
        slow: Boolean = false,
    ): CampaignBattleFrame {
        val unit = ActorRuntimeState.fresh(hero).toCombatant(hero)
        val order = TurnOrder(listOf(InitiativeRoll(profile.npc, 20, 20), InitiativeRoll(hero.hero, 1, 1)))
        val initial = CombatState(mapOf(hero.hero to unit, profile.npc to profile.unit(unit.point, null)))
        var state = order.startTurn(initial, profile.npcSpeed.toDouble())
        val trigger = Trigger(profile.npc, hero.hero, TurnId("battle-1-0"))
        conditions.forEach { state = engine.apply(state, trigger, Effect.ApplyCondition(it)) }
        if (slow) state = state.applyTimedMastery(profile.npc, hero.hero, WeaponMastery.SLOW)
        state = engine.apply(state, trigger, damage(unit.actor.maxHp.value))
        val frame = CampaignBattleFrame(state, order)
        return if (party) turns(hero).advance(frame, noDice) else reducer(hero).apply(frame, BattleOrder.END_TURN)
    }

    protected fun save(frame: CampaignBattleFrame, party: Boolean, face: Int, hero: CharacterSheet = sheet): CampaignBattleFrame {
        faces.add(face)
        return if (party) turns(hero).deathSave(frame, engine) else reducer(hero).apply(frame, BattleOrder.DEATH_SAVE)
    }

    protected fun act(frame: CampaignBattleFrame, party: Boolean, order: BattleOrder, hero: CharacterSheet = sheet): CampaignBattleFrame =
        if (party) {
            PartyBattleActions(mapOf(hero.hero to hero), mapOf(hero.hero to 30), profile, engine).apply(frame, order.name)
        } else {
            reducer(hero).apply(frame, order)
        }
}
