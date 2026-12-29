package ai.aetherion.server

import ai.aetherion.rules.HeroArmor
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

/** SRD 5.2.1 pp29,51: recorded initiative owns one class speed contribution, never another on resume. */
internal class FifthClassMovementTest : CampaignCureFixture() {
    @Test
    fun barbarianGainsTenFeetOnlyFromFiveAndAllowsMediumArmorAndShield() {
        for (armor in listOf(null, HeroArmor.LEATHER, HeroArmor.HALF_PLATE, HeroArmor.CHAIN_MAIL)) {
            assertBarbarianSpeed(armor, false)
            assertBarbarianSpeed(armor, true)
        }
    }

    private fun assertBarbarianSpeed(armor: HeroArmor?, shield: Boolean) {
        val fourth = sheet(ClassBasis.BARBARIAN, armor, shield, false)
        val fifth = sheet(ClassBasis.BARBARIAN, armor, shield, true)
        assertEquals(30, fourth.openingSpeed(30))
        val expected = if (armor == HeroArmor.CHAIN_MAIL) 30 else 40
        assertEquals(expected, fifth.openingSpeed(30))
        if (expected == 30) assertThrows(IllegalArgumentException::class.java) { fifth.requireRecordedSpeed(40) }
    }

    @Test
    fun fifthLevelMonkRetainsTenFeetAndArmorOrShieldSuppressIt() {
        assertEquals(40, sheet(ClassBasis.MONK, null, false, true).openingSpeed(30))
        assertEquals(30, sheet(ClassBasis.MONK, null, true, true).openingSpeed(30))
        assertEquals(30, sheet(ClassBasis.MONK, HeroArmor.LEATHER, false, true).openingSpeed(30))
        assertEquals(30, sheet(ClassBasis.FIGHTER, null, false, true).openingSpeed(30))
    }

    @Test
    fun duelRecordsFastMovementOnceAndReplayRetainsTheOriginalSpeed() {
        val sheet = sheet(ClassBasis.BARBARIAN, HeroArmor.HALF_PLATE, true, true)
        faces.addAll(listOf(20, 1))
        val result = battle.start(sheet, ActorRuntimeState.fresh(sheet), 35)
        assertEquals(45, result.journal.speed)
        assertEquals(45.0, result.actor.movementLeft)
        assertEquals(result.actor, battle.resume(sheet, result.journal).actor)
        val legacy = result.journal.copy(speed = 35)
        assertEquals(35.0, battle.resume(sheet, legacy).actor.movementLeft)
    }

    private fun sheet(basis: ClassBasis, armor: HeroArmor?, shield: Boolean, fifth: Boolean): CharacterSheet =
        characterInput(basis).copy(armor = armor, shield = shield).build(
            hero(basis),
            battle.armorTable,
            gain = if (fifth) fifthFeatureGain(basis) else fourthFeatureGain(basis),
        )
}
