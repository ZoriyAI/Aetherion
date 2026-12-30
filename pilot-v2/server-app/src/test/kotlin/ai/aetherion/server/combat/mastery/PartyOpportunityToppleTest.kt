package ai.aetherion.server

import ai.aetherion.domain.CreatureSize
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.withSituationalModifiers
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyOpportunityToppleTest : PartyWeaponMasteryFixture() {
    private fun motion(sheet: CharacterSheet) = PartyBattleMovement(mapOf(sheet.hero to sheet, ally.hero to ally), profile, engine)

    private fun pending(sheet: CharacterSheet, left: Double = 30.0): CampaignBattleFrame {
        val initial = frame(sheet).withUnit(firstResident) { temporary(it, 20).tweaked(movementLeft = left) }
        val start = initial.copy(order = initial.order.copy(index = 2))
        return motion(sheet).move(start, BattleOrder.RETREAT, sheet.hero)
    }

    @Test
    fun exactConDcAppliesBeforeTheQueueAndKeepsDamageForEveryAdmittedToppleKind() {
        for (kind in listOf("quarterstaff", "battleaxe", "trident")) {
            val sheet = armed(kind, strength = 16)
            for ((save, prone) in listOf(12 to true, 13 to false)) {
                val waiting = pending(sheet)
                assertEquals(listOf(WeaponMastery.TOPPLE), motion(sheet).reactionMasteries(waiting))
                faces.addAll(listOf(15, 1, save))
                val result = motion(sheet).answer(waiting, BattleOrder.ACCEPT_WEAPON, WeaponMastery.TOPPLE)
                assertEquals(true, result.hit)
                assertEquals(4, result.damage)
                assertEquals(4, result.state.impact?.taken)
                assertEquals(prone, Condition.PRONE in result.state.fighters.getValue(firstResident).conditions)
                assertEquals(ally.hero, result.next)
                assertEquals(Point3(5.0, 0.0, 0.0), result.state.fighters.getValue(firstResident).point)
                assertEquals(0, result.state.fighters.getValue(sheet.hero).resources.getValue(Resource(Pool.REACTION)).left)
            }
        }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun proneChargesCrawlingAndPreservesOtherReactionsWhenTheStepIsNoLongerAffordable() {
        val sheet = armed("quarterstaff", strength = 16)
        for (left in listOf(5.0, 10.0)) {
            val waiting = pending(sheet, left)
            faces.addAll(listOf(15, 1, 1))
            val hit = motion(sheet).answer(waiting, BattleOrder.ACCEPT_WEAPON, WeaponMastery.TOPPLE)
            val result = if (left == 10.0) motion(sheet).answer(hit, BattleOrder.DECLINE) else hit
            assertNull(result.passage)
            assertEquals(if (left == 5.0) 5.0 else 0.0, result.state.fighters.getValue(firstResident).movementLeft)
            assertEquals(Point3(if (left == 5.0) 5.0 else 10.0, 0.0, 0.0), result.state.fighters.getValue(firstResident).point)
            assertEquals(1, result.state.fighters.getValue(ally.hero).resources.getValue(Resource(Pool.REACTION)).left)
        }
    }

    @Test
    fun nextReactorSeesProneBeforeItsAttackAndTheStepIsChargedOnlyOnce() {
        val sheet = armed("quarterstaff", strength = 16)
        val waiting = pending(sheet)
        faces.addAll(listOf(15, 1, 1))
        val next = motion(sheet).answer(waiting, BattleOrder.ACCEPT_WEAPON, WeaponMastery.TOPPLE)
        faces.addAll(listOf(2, 18))
        val moved = motion(sheet).answer(next, BattleOrder.ACCEPT)
        assertEquals(true, moved.hit)
        assertEquals(listOf(20, 6, 20, 20, 20), thrown)
        assertEquals(20.0, moved.state.fighters.getValue(firstResident).movementLeft)
        assertEquals(Point3(10.0, 0.0, 0.0), moved.state.fighters.getValue(firstResident).point)
        assertNull(moved.passage)
    }

    @Test
    fun immuneHitStillTopplesButMissAndDeclineDoNotRollTheConSave() {
        val sheet = armed("quarterstaff", strength = 16)
        val waiting = pending(sheet)
        val immune = waiting.withUnit(firstResident) {
            it.withSituationalModifiers(values = mapOf(ModifierId("immune") to Modifier.Immune(DamageType.BLUDGEONING)))
        }
        faces.addAll(listOf(15, 1, 1))
        val hit = motion(sheet).answer(immune, BattleOrder.ACCEPT_WEAPON, WeaponMastery.TOPPLE)
        assertEquals(0, hit.damage)
        assertTrue(Condition.PRONE in hit.state.fighters.getValue(firstResident).conditions)
        faces.add(1)
        val miss = motion(sheet).answer(pending(sheet), BattleOrder.ACCEPT_WEAPON, WeaponMastery.TOPPLE)
        assertEquals(false, miss.hit)
        assertFalse(Condition.PRONE in miss.state.fighters.getValue(firstResident).conditions)
        motion(sheet).answer(pending(sheet), BattleOrder.DECLINE)
        assertEquals(listOf(20, 6, 20, 20), thrown)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun untrainedCrossWeaponUnreviewedAndNonweaponClaimsRejectBeforeRolling() {
        for (sheet in listOf(armed("quarterstaff", trained = false), armed("longsword"), armed("warhammer"))) {
            val waiting = pending(sheet)
            assertFalse(WeaponMastery.TOPPLE in motion(sheet).reactionMasteries(waiting))
            assertThrows(IllegalArgumentException::class.java) {
                motion(sheet).answer(waiting, BattleOrder.ACCEPT_WEAPON, WeaponMastery.TOPPLE)
            }
        }
        val sheet = armed("quarterstaff")
        val waiting = pending(sheet)
        assertThrows(IllegalArgumentException::class.java) { motion(sheet).answer(waiting, BattleOrder.ACCEPT, WeaponMastery.TOPPLE) }
        val facts = requireNotNull(catalog.findRecord(CampaignCommonerBaselinePolicy.KEY)?.facts?.monster)
        val unreviewed = waiting.withUnit(firstResident) { it.tweaked(form = facts.copy(size = CreatureSize.LARGE)) }
        assertFalse(WeaponMastery.TOPPLE in motion(sheet).reactionMasteries(unreviewed))
        assertThrows(IllegalArgumentException::class.java) {
            motion(sheet).answer(unreviewed, BattleOrder.ACCEPT_WEAPON, WeaponMastery.TOPPLE)
        }
        assertTrue(thrown.isEmpty())
    }
}
