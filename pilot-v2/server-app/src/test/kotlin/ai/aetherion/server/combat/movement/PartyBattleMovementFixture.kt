package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.InitiativeRoll
import ai.aetherion.rules.TurnOrder
import ai.aetherion.rules.relocated

internal abstract class PartyBattleMovementFixture : CombatFixture() {
    protected val first = sheet("p1")
    protected val second = sheet("p2")
    protected val npc = ActorId("resident:opening")
    protected val profile = CampaignBattleProfile(catalog)
    protected val sheets = linkedMapOf(first.hero to first, second.hero to second)
    protected val motion = PartyBattleMovement(sheets, profile, engine)

    protected fun sheet(id: String): CharacterSheet = characterInput(ClassBasis.FIGHTER).copy(
        strength = 10,
        dexterity = 10,
        armor = null,
        shield = false,
    ).build(TrialHero(id, id, ClassBasis.FIGHTER, "Open ground"))

    protected fun frame(current: ActorId = npc): CampaignBattleFrame {
        val units = listOf(
            fighter(first.hero).relocated(point = Point3(0.0, 0.0, 0.0)),
            fighter(second.hero).relocated(point = Point3(0.0, 5.0, 0.0)),
            fighter(npc).relocated(point = Point3(5.0, 0.0, 0.0)),
        ).associateBy { it.actor.id }
        val entries = listOf(first.hero, second.hero, npc).map { InitiativeRoll(it, 10, 10) }
        return CampaignBattleFrame(
            CombatState(units, metric = DistanceMetric.TACTICAL_GRID_5FT),
            TurnOrder(
                entries,
                entries.indexOfFirst {
                    it.actor ==
                        current
                },
            ),
        )
    }
}
