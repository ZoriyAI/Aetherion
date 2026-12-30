package ai.aetherion.server

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.applyTimedMastery
import ai.aetherion.rules.withSituationalModifiers
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyWeaponMasteryToppleTest : PartyWeaponMasteryFixture() {
    @Test
    fun commonerConSaveUsesProficiencyAndTheAttackAbilityAtExactDc() {
        val sheet = armed("quarterstaff", strength = 16)
        listOf(12 to true, 13 to false).forEach { (save, prone) ->
            val start = frame(sheet).withUnit(firstResident) { temporary(it, 20) }
            faces.addAll(listOf(15, 1, save))
            val result = actions(sheet).apply(start, "TOPPLE:resident:opening")
            assertEquals(true, result.hit)
            assertEquals(4, result.damage)
            assertEquals(prone, Condition.PRONE in result.state.fighters.getValue(firstResident).conditions)
            assertEquals(0, result.state.fighters.getValue(sheet.hero).resources.getValue(Resource(Pool.ACTION)).left)
        }
        assertEquals(listOf(20, 6, 20, 20, 6, 20), thrown)
    }

    @Test
    fun topplingDoesNotRequireDamageAndMissDoesNotRollConSave() {
        val sheet = armed("quarterstaff")
        faces.add(1)
        val miss = actions(sheet).apply(frame(sheet), "TOPPLE:resident:opening")
        assertEquals(false, miss.hit)
        assertFalse(Condition.PRONE in miss.state.fighters.getValue(firstResident).conditions)
        val immune = frame(sheet).withUnit(firstResident) {
            it.withSituationalModifiers(values = mapOf(ModifierId("immunity") to Modifier.Immune(DamageType.BLUDGEONING)))
        }
        faces.addAll(listOf(15, 1, 1))
        val result = actions(sheet).apply(immune, "TOPPLE:resident:opening")
        assertEquals(0, result.damage)
        assertTrue(Condition.PRONE in result.state.fighters.getValue(firstResident).conditions)
        assertEquals(listOf(20, 20, 6, 20), thrown)
    }

    @Test
    fun standingUsesSlowAdjustedSpeedAndPreservesAction() {
        val sheet = armed("club", strength = 16)
        val start = frame(sheet).withUnit(sheet.hero) { it.tweaked(conditions = setOf(Condition.PRONE)) }
        val slowed = start.copy(state = start.state.applyTimedMastery(firstResident, sheet.hero, WeaponMastery.SLOW))
        val result = actions(sheet).apply(slowed, "STAND")
        val unit = result.state.fighters.getValue(sheet.hero)
        assertEquals(10.0, unit.movementLeft)
        assertFalse(Condition.PRONE in unit.conditions)
        assertEquals(1, unit.resources.getValue(Resource(Pool.ACTION)).left)
    }

    @Test
    fun standingWithHeavyArmorAndSlowChargesHalfOfTheRemainingSpeedLimit() {
        val sheet = armed("club", strength = 10)
        val speed = CampaignBattleArmor.speed(sheet, 30).toDouble()
        assertEquals(20.0, speed)
        val start = frame(sheet).withUnit(sheet.hero) { it.tweaked(conditions = setOf(Condition.PRONE), movementLeft = speed) }
        val slowed = start.copy(state = start.state.applyTimedMastery(firstResident, sheet.hero, WeaponMastery.SLOW))
        val result = actions(sheet).apply(slowed, "STAND")
        assertEquals(5.0, result.state.fighters.getValue(sheet.hero).movementLeft)
    }
}
