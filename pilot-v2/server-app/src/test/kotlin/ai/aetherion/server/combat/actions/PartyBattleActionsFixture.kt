package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorState
import ai.aetherion.domain.Point3
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Combatant
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.InitiativeRoll
import ai.aetherion.rules.TurnOrder

internal abstract class PartyBattleActionsFixture : CombatFixture() {
    protected val profile = CampaignBattleProfile(catalog)
    protected val caster = sheet("p1", ClassBasis.BARD, true)
    protected val ally = sheet("p2", ClassBasis.FIGHTER)
    protected val firstResident = ActorId("resident:opening")
    protected val secondResident = ActorId("resident:contact")

    protected fun sheet(
        id: String,
        basis: ClassBasis,
        prepared: Boolean = false,
        held: HeldWeapon? = null,
        armor: HeroArmor? = null,
        shield: Boolean = false,
        strength: Int = 10,
    ): CharacterSheet = characterInput(basis).copy(
        strength = 10,
        dexterity = 10,
        constitution = 20,
        charisma = 16,
        wisdom = 18,
        armor = armor,
        shield = shield,
    ).build(TrialHero(id, "Renamed participant", basis, "Different premise"), HeroArmorTable.load(catalog), held, prepared)

    protected fun frame(first: CharacterSheet = caster): CampaignBattleFrame {
        val units = listOf(
            ActorRuntimeState.fresh(first).copy(movementLeft = 30.0).toCombatant(first),
            ActorRuntimeState.fresh(ally).copy(movementLeft = 30.0).toCombatant(ally).copy(point = Point3(0.0, 5.0, 0.0)),
            resident(firstResident, Point3(5.0, 0.0, 0.0)),
            resident(secondResident, Point3(5.0, 5.0, 0.0)),
        ).associateBy { it.actor.id }
        val lines = units.keys.flatMap { from -> units.keys.filter { it != from }.map { to -> (from to to) to profile.path } }.toMap()
        val state = CombatState(units, metric = DistanceMetric.TACTICAL_GRID_5FT, lines = lines)
        val order = TurnOrder(units.keys.map { InitiativeRoll(it, 10, 10) })
        return CampaignBattleFrame(state, order).beginTurn(0, CampaignBattleArmor.speed(first, 30).toDouble())
    }

    protected fun CampaignBattleFrame.beginTurn(index: Int, speed: Double = 30.0): CampaignBattleFrame {
        val active = order.copy(index = index)
        return copy(order = active, state = active.startTurn(state, speed))
    }

    private fun resident(id: ActorId, point: Point3): Combatant {
        val unit = profile.unit(zero)
        return unit.copy(actor = ActorState(id, unit.actor.hp, unit.actor.maxHp), point = point, movementLeft = 30.0)
    }

    protected fun actions(first: CharacterSheet = caster, speed: Int = 30): PartyBattleActions = PartyBattleActions(
        mapOf(first.hero to first, ally.hero to ally),
        mapOf(first.hero to speed, ally.hero to 30, firstResident to profile.npcSpeed, secondResident to profile.npcSpeed),
        profile,
        engine,
    )

    protected fun CampaignBattleFrame.withUnit(id: ActorId, update: (Combatant) -> Combatant): CampaignBattleFrame =
        copy(state = state.copy(fighters = state.fighters + (id to update(state.fighters.getValue(id)))))
}
