package ai.aetherion.server

import ai.aetherion.domain.CreatureSize
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyWeaponMasteryPushTest : PartyWeaponMasteryFixture() {
    @Test
    fun unreviewedBodiesCannotReceiveCommonerOnlyRiders() {
        val commoner = requireNotNull(catalog.findRecord(CampaignCommonerBaselinePolicy.KEY)?.facts?.monster)
        listOf(CreatureSize.LARGE, CreatureSize.HUGE, CreatureSize.GARGANTUAN).forEach { size ->
            val sheet = armed("warhammer")
            val start = frame(sheet).withUnit(firstResident) { it.tweaked(form = commoner.copy(size = size)) }
            val action = actions(sheet)
            assertFalse(action.legal(start).any { it.startsWith("PUSH") })
            assertTrue("WEAPON:resident:opening" in action.legal(start))
            assertThrows(IllegalArgumentException::class.java) { action.apply(start, "PUSH5:resident:opening") }
        }
        assertEquals(emptyList<Int>(), thrown)
    }

    @Test
    fun fiveAndTenFootChoicesCheckEveryCrossedCell() {
        val sheet = armed("warhammer")
        val start = frame(sheet).withUnit(secondResident) { it.relocated(point = Point3(15.0, 0.0, 0.0)) }
        val action = actions(sheet)
        assertTrue("PUSH5:resident:opening" in action.legal(start))
        assertFalse("PUSH10:resident:opening" in action.legal(start))
        assertThrows(IllegalArgumentException::class.java) { action.apply(start, "PUSH10:resident:opening") }
        val blocked = start.withUnit(secondResident) { it.relocated(point = Point3(10.0, 0.0, 0.0)) }
        assertFalse(action.legal(blocked).any { it.startsWith("PUSH") })
        assertTrue("WEAPON:resident:opening" in action.legal(blocked))
        assertEquals(emptyList<Int>(), thrown)
    }

    @Test
    fun forcedPushReleasesGrappleWithoutMovementCostOrOpportunityAttack() {
        val sheet = armed("warhammer")
        val start = frame(sheet).withUnit(firstResident) { temporary(it, 20) }
        val context = Trigger(sheet.hero, firstResident, turn)
        val held = start.copy(state = engine.apply(start.state, context, Effect.ApplyCondition(Condition.GRAPPLED)))
        faces.addAll(listOf(15, 1))
        val result = actions(sheet).apply(held, "PUSH10:resident:opening")
        val target = result.state.fighters.getValue(firstResident)
        assertEquals(Point3(15.0, 0.0, 0.0), target.point)
        assertFalse(Condition.GRAPPLED in target.conditions)
        assertEquals(30.0, target.movementLeft)
        assertEquals(1, target.resources.getValue(Resource(Pool.REACTION)).left)
        assertNull(result.state.window)
        assertNull(result.passage)
        assertEquals(listOf(20, 8), thrown)
    }

    @Test
    fun diagonalFiveFootPushUsesTheSameStraightGridRay() {
        val sheet = armed("warhammer")
        val start = frame(sheet)
            .withUnit(firstResident) { it.relocated(point = Point3(5.0, 5.0, 0.0)) }
            .withUnit(secondResident) { it.relocated(point = Point3(20.0, 5.0, 0.0)) }
        faces.addAll(listOf(15, 1))
        val result = actions(sheet).apply(start, "PUSH5:resident:opening")
        assertEquals(Point3(10.0, 10.0, 0.0), result.state.fighters.getValue(firstResident).point)
    }
}
