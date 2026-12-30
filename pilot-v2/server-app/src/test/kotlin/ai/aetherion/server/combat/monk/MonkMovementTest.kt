package ai.aetherion.server

import ai.aetherion.rules.HeroArmor
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class MonkMovementTest : CampaignCureFixture() {
    private fun monk(armor: HeroArmor? = null, shield: Boolean = false, advanced: Boolean = true): CharacterSheet {
        val input = characterInput(ClassBasis.MONK).copy(armor = armor, shield = shield)
        val hero = TrialHero("p1", "Тали", ClassBasis.MONK, "Звонарь")
        val first = input.build(hero, battle.armorTable)
        val gain = if (advanced) LevelGain(null, LevelGain.fixedGain(first)) else null
        return input.build(hero, battle.armorTable, gain = gain)
    }

    @Test
    fun armorAndShieldSuppressOnlyTheSpeedBonusAndUntrainedArmorStillRollsDisadvantage() {
        val armored = monk(armor = HeroArmor.CHAIN_MAIL)
        val shielded = monk(shield = true)
        for (sheet in listOf(armored, shielded)) {
            assertEquals(35, sheet.openingSpeed(35))
            assertEquals(2, sheet.focusLimit)
            assertThrows(IllegalArgumentException::class.java) { sheet.requireRecordedSpeed(45) }
        }
        faces.addAll(listOf(20, 19, 1))
        val ready = battle.start(armored, ActorRuntimeState.fresh(armored), 30)
        assertTrue(faces.isEmpty())
        assertEquals(30.0, ready.actor.movementLeft)
        assertTrue("PATIENT_DEFENSE_FOCUS" in (ready.view["legal"] as List<*>))
        assertEquals(30, monk(advanced = false).openingSpeed(30))
        assertEquals(35, growthSheet(ClassBasis.ROGUE).openingSpeed(35))
    }

    @Test
    fun speedIsCapturedOnceAndAHistoricalBattleStillUsesTheOriginalAllowance() {
        val sheet = monk()
        for (speed in listOf(30, 35)) {
            faces.addAll(listOf(20, 1))
            val fresh = battle.start(sheet, ActorRuntimeState.fresh(sheet), speed)
            assertEquals(speed + 10, fresh.journal.speed)
            assertEquals((speed + 10).toDouble(), fresh.actor.movementLeft)
            assertEquals(fresh.actor, battle.resume(sheet, fresh.journal).actor)
            val old = fresh.journal.copy(speed = speed)
            assertEquals(speed.toDouble(), battle.resume(sheet, old).actor.movementLeft)
            val rushed = battle.act(sheet, old, BattleOrder.STEP_OF_WIND_FOCUS)
            assertEquals(speed * 2.0, rushed.actor.movementLeft)
            assertEquals(rushed.actor, battle.resume(sheet, rushed.journal).actor)
        }
    }

    @Test
    fun lazyFocusIsPersonalAndCannotBeForgedOrDropped() {
        val sheet = monk()
        val actor = ActorRuntimeState.fresh(sheet)
        assertTrue(actor.resources.none { it.pool == Pool.FOCUS })
        val shown = actor.withClassCounters(sheet)
        assertEquals(RuntimePool(Pool.FOCUS, 2, 2), shown.resources.last())
        assertEquals(shown, shown.withClassCounters(sheet))
        val unit = shown.toCombatant(sheet)
        assertThrows(IllegalArgumentException::class.java) { shown.update(unit.tweaked(resources = unit.resources - Resource(Pool.FOCUS))) }
        for (wrong in listOf(monk(advanced = false), growthSheet(ClassBasis.ROGUE), sheet)) {
            val fresh = ActorRuntimeState.fresh(wrong)
            val illicit = RuntimePool(Pool.FOCUS, 1, if (wrong == sheet) 3 else 2)
            assertThrows(IllegalArgumentException::class.java) { fresh.copy(resources = fresh.resources + illicit).toCombatant(wrong) }
        }
    }
}
