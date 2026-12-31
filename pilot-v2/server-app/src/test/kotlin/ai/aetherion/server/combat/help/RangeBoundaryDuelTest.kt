package ai.aetherion.server

import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Trigger
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** A projected whole-foot label must never grant a strike. */
internal class RangeBoundaryDuelTest : CampaignCureFixture() {
    @Test
    fun integerDisplayCannotReduceTheActualDistanceToAnEnemy() {
        val sheet = cureSheet(ClassBasis.FIGHTER, prepared = false)
        val start = begin(sheet).frame
        val profile = CampaignBattleProfile(catalog)
        val view = CampaignBattleView(sheet, profile, 30)
        val units = start.state.fighters
        val hero = units.getValue(sheet.hero).tweaked(point = Point3(0.0, 0.0, 0.0))
        fun legal(point: Point3): List<String> {
            val enemy = units.getValue(profile.npc).tweaked(point = point)
            val fighters = units + (sheet.hero to hero) + (profile.npc to enemy)
            return view.legal(start.copy(state = start.state.copy(fighters = fighters, metric = DistanceMetric.EUCLIDEAN_3D)))
        }
        assertTrue("STRIKE" in legal(Point3(3.0, 4.0, 0.0)))
        assertFalse("STRIKE" in legal(Point3(3.0, 4.0, 1e-8)))
        assertFalse("STRIKE" in legal(Point3(5.9, 0.0, 0.0)))
    }

    @Test
    fun frightenedHeroCanRetreatButCannotApproachTheSource() {
        val sheet = cureSheet(ClassBasis.FIGHTER, prepared = false)
        val start = begin(sheet).frame
        val profile = CampaignBattleProfile(catalog)
        val view = CampaignBattleView(sheet, profile, 30)
        val units = start.state.fighters
        val hero = units.getValue(sheet.hero).tweaked(point = Point3(0.0, 0.0, 0.0))
        val enemy = units.getValue(profile.npc).tweaked(point = Point3(15.0, 0.0, 0.0))
        val ready = start.state.copy(fighters = units + (sheet.hero to hero) + (profile.npc to enemy))
        assertTrue("APPROACH" in view.legal(start.copy(state = ready)))
        val cause = Trigger(profile.npc, sheet.hero, TurnId("fear"))
        val afraid = engine.apply(ready, cause, Effect.ApplyCondition(Condition.FRIGHTENED))
        val frame = start.copy(state = afraid)
        val orders = view.legal(frame)
        assertTrue("RETREAT" in orders)
        assertFalse("APPROACH" in orders)
        val step = Trigger(sheet.hero, sheet.hero, TurnId("step"))
        fun move(order: BattleOrder) = engine.apply(afraid, step, Effect.MoveActor(frame.duelDestination(profile.npc, order)))
        assertThrows(IllegalArgumentException::class.java) { move(BattleOrder.APPROACH) }
        val escaped = move(BattleOrder.RETREAT).fighters.getValue(sheet.hero)
        assertEquals(Point3(-5.0, 0.0, 0.0), escaped.point)
        assertEquals(hero.movementLeft - 5.0, escaped.movementLeft)
    }
}
