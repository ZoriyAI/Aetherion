package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Counter
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.DistanceMetric
import ai.aetherion.rules.Effect
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.Trigger
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Menus, public warnings and execution must use identical destinations and bound reaction options. */
internal class CampaignGridMovementAdmissionTest : CombatFixture() {
    private val sheet = characterInput(ClassBasis.FIGHTER).copy(
        strength = 10,
        dexterity = 10,
        armor = null,
        shield = false,
    ).build(TrialHero("p1", "Wayfarer", ClassBasis.FIGHTER, "Open field"))
    private val profile = CampaignBattleProfile(catalog)
    private val view = CampaignBattleView(sheet, profile, 30)
    private val motion = CampaignBattleMovement(sheet, profile, engine)

    private fun frame(): CampaignBattleFrame {
        val dice = ArrayDeque(listOf(20, 1))
        return profile.initial(sheet, ActorRuntimeState.fresh(sheet), 30, DicePort { dice.removeFirst() }, null)
    }

    private fun reposition(frame: CampaignBattleFrame, who: ActorId, point: Point3): CampaignBattleFrame {
        val unit = frame.state.fighters.getValue(who).tweaked(point = point)
        return frame.copy(state = frame.state.copy(fighters = frame.state.fighters + (who to unit)))
    }

    private fun option(frame: CampaignBattleFrame, key: String): Map<*, *> =
        (view.view(frame, emptyList())["stepOptions"] as List<*>).map { it as Map<*, *> }.single { it["order"] == key }

    @Test
    fun legacyDirectionsFollowEqualXAndDiagonalPositionsWithoutInventingAnotherMovementRule() {
        val vertical = reposition(frame(), profile.npc, Point3(0.0, 15.0, 0.0))
        assertTrue("APPROACH" in view.legal(vertical))
        val approached = motion.move(vertical, BattleOrder.APPROACH)
        assertEquals(Point3(0.0, 5.0, 0.0), approached.state.fighters.getValue(sheet.hero).point)
        val retreated = motion.move(approached, BattleOrder.RETREAT)
        assertEquals(zero, retreated.state.fighters.getValue(sheet.hero).point)
        assertEquals(20.0, retreated.state.fighters.getValue(sheet.hero).movementLeft)
        val shifted = reposition(reposition(frame(), sheet.hero, Point3(20.0, -10.0, 0.0)), profile.npc, Point3(35.0, 5.0, 0.0))
        val diagonal = motion.move(shifted, BattleOrder.APPROACH)
        assertEquals(Point3(25.0, -5.0, 0.0), diagonal.state.fighters.getValue(sheet.hero).point)
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun blockedSightRemovesOnlyReactionWarningAndCrossingDoesNotPauseOrSpendReaction() {
        for (line in listOf(SightLine(Cover.TOTAL, false), SightLine(Cover.NONE, true))) {
            val initial = frame()
            val blocked = initial.copy(state = initial.state.copy(lines = mapOf((profile.npc to sheet.hero) to line)))
            assertEquals(emptyList<String>(), option(blocked, "STEP_W")["reactors"])
            assertEquals(5, option(blocked, "STEP_W")["cost"])
            val moved = motion.move(blocked, BattleOrder.STEP_W)
            assertNull(moved.passage)
            assertEquals(Point3(-5.0, 0.0, 0.0), moved.state.fighters.getValue(sheet.hero).point)
            assertEquals(25.0, moved.state.fighters.getValue(sheet.hero).movementLeft)
            assertEquals(1, moved.state.fighters.getValue(profile.npc).resources.getValue(reaction).left)
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun blindedOrSpentReactorsAndDisengagedMoversHaveNoWarningOrReactionWindow() {
        val initial = frame()
        val npc = initial.state.fighters.getValue(profile.npc)
        val variants = listOf(
            initial.copy(
                state = initial.state.copy(
                    fighters =
                    initial.state.fighters + (profile.npc to npc.tweaked(conditions = setOf(Condition.BLINDED))),
                ),
            ),
            initial.copy(
                state = initial.state.copy(
                    fighters =
                    initial.state.fighters + (profile.npc to npc.tweaked(resources = npc.resources + (reaction to Counter(0, 1)))),
                ),
            ),
            initial.copy(disengaged = setOf(sheet.hero)),
        )
        assertEquals(listOf("npc"), option(initial, "STEP_W")["reactors"])
        for (start in variants) {
            assertEquals(emptyList<String>(), option(start, "STEP_W")["reactors"])
            assertNull(motion.move(start, BattleOrder.STEP_W).passage)
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun fearAndCrawlingCostCannotBeBypassedWithAForgedDirectionalKey() {
        val far = reposition(frame(), profile.npc, Point3(15.0, 0.0, 0.0))
        val cause = Trigger(profile.npc, sheet.hero, turn)
        val afraid = far.copy(state = engine.apply(far.state, cause, Effect.ApplyCondition(Condition.FRIGHTENED)))
        assertFalse("STEP_E" in view.legal(afraid))
        assertFalse("APPROACH" in view.legal(afraid))
        assertTrue("STEP_W" in view.legal(afraid))
        assertThrows(IllegalArgumentException::class.java) { motion.move(afraid, BattleOrder.STEP_E) }
        assertEquals(30.0, afraid.state.fighters.getValue(sheet.hero).movementLeft)
        val unit = far.state.fighters.getValue(sheet.hero).tweaked(conditions = setOf(Condition.PRONE), movementLeft = 5.0)
        val crawling = far.copy(state = far.state.copy(fighters = far.state.fighters + (sheet.hero to unit)))
        assertTrue(view.legal(crawling).none { it in gridOrderKeys })
        assertThrows(IllegalArgumentException::class.java) { motion.move(crawling, BattleOrder.STEP_W) }
        assertEquals(unit, crawling.state.fighters.getValue(sheet.hero))
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun nonGridMetricAndPendingReactionExposeNoGridCommandAndCannotExecuteAForgedStep() {
        val initial = frame()
        val continuous = initial.copy(state = initial.state.copy(metric = DistanceMetric.EUCLIDEAN_3D))
        assertTrue(view.legal(continuous).none { it in gridOrderKeys })
        assertThrows(IllegalArgumentException::class.java) { motion.move(continuous, BattleOrder.STEP_N) }
        val paused = motion.move(initial, BattleOrder.STEP_W)
        assertEquals(listOf("ACCEPT", "DECLINE"), view.legal(paused))
        assertFalse("stepOptions" in view.view(paused, emptyList()))
        assertTrue(thrown.isEmpty())
    }
}
