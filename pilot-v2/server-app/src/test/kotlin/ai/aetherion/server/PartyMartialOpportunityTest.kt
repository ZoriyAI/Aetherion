package ai.aetherion.server

import ai.aetherion.domain.Point3
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyMartialOpportunityTest : PartyBattleMovementFixture() {
    private val monk = characterInput(ClassBasis.MONK).copy(
        strength = 10,
        dexterity = 14,
        armor = null,
        shield = false,
    ).build(TrialHero("p1", "Сова", ClassBasis.MONK, "Другие имена"))
    private val local = PartyBattleMovement(linkedMapOf(monk.hero to monk, second.hero to second), profile, engine)

    @Test
    fun martialAttackBelongsToTheActualReactorAndPreservesTheNextChoice() {
        val waiting = local.move(frame(), BattleOrder.RETREAT, first.hero)
        assertEquals(monk.hero, waiting.next)
        faces.addAll(listOf(15, 2))
        val next = local.answer(waiting, BattleOrder.valueOf("ACCEPT_ART_DEX_DIE"))
        assertEquals(second.hero, next.next)
        assertEquals(4, next.damage)
        assertEquals(Point3(5.0, 0.0, 0.0), next.state.fighters.getValue(npc).point)
        val reaction = Resource(Pool.REACTION)
        assertEquals(0, next.state.fighters.getValue(monk.hero).resources.getValue(reaction).left)
        assertEquals(1, next.state.fighters.getValue(second.hero).resources.getValue(reaction).left)
        val done = local.answer(next, BattleOrder.DECLINE)
        assertEquals(Point3(10.0, 0.0, 0.0), done.state.fighters.getValue(npc).point)
        assertEquals(listOf(20, 6), thrown)
    }

    @Test
    fun hiddenCrossingDoesNotExposeMartialOptionsFromTheProfileOpenPath() {
        val initial = frame()
        val hidden = initial.copy(state = initial.state.copy(lines = mapOf(monk.hero to npc to profile.path.copy(obscured = true))))
        val waiting = local.move(hidden, BattleOrder.RETREAT, first.hero)
        assertEquals(second.hero, waiting.next)
        assertTrue(thrown.isEmpty())
        assertEquals(1, waiting.state.fighters.getValue(monk.hero).resources.getValue(Resource(Pool.REACTION)).left)
    }
}
