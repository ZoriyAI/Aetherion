package ai.aetherion.server

import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.HitPoints
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import org.junit.jupiter.params.provider.EnumSource

/** Exercises shared party/duel entry points with validated earned level-five sheets and deterministic misses. */
internal class ExtraAttackBattleTest : ExtraAttackBattleFixture() {
    @ParameterizedTest
    @EnumSource(ClassBasis::class)
    fun onlyTheFiveEligibleClassesCanChooseASecondPartyAttackWithASeparateTarget(basis: ClassBasis) {
        val sheet = fifth(basis)
        val actions = actions(sheet)
        val initial = frame(sheet)
        faces.add(1)
        val first = actions.apply(initial, "STRIKE:${firstResident.raw}")
        assertEquals(0, left(first, Pool.ACTION))
        assertEquals(1, left(first, Pool.BONUS_ACTION))
        assertEquals(1, left(first, Pool.REACTION))
        assertEquals(initial.state.fighters.getValue(sheet.hero).movementLeft, first.state.fighters.getValue(sheet.hero).movementLeft)
        assertFalse("DODGE" in actions.legal(first))
        assertFalse("DISENGAGE" in actions.legal(first))
        assertEquals(eligible(basis), "STRIKE:${secondResident.raw}" in actions.legal(first))
        if (eligible(basis)) {
            faces.add(12)
            val second = actions.apply(first, "STRIKE:${secondResident.raw}")
            assertEquals(true, second.hit)
            assertEquals(2, second.damage)
            assertEquals(first.state.fighters.getValue(firstResident), second.state.fighters.getValue(firstResident))
            assertEquals(
                first.state.fighters.getValue(secondResident).actor.hp.value - 2,
                second.state.fighters.getValue(secondResident).actor.hp.value,
            )
            assertFalse(actions.legal(second).any { it.startsWith("STRIKE:") || it.startsWith("ART_") })
            assertThrows(IllegalArgumentException::class.java) { actions.apply(second, "STRIKE:${firstResident.raw}") }
        }
        assertTrue(faces.isEmpty())
    }

    @ParameterizedTest
    @EnumSource(ClassBasis::class, names = ["BARBARIAN", "FIGHTER", "MONK", "PALADIN", "RANGER"])
    fun duelJournalReplaysThePaidAttackAndKeepsExactlyOneMoreAttack(basis: ClassBasis) {
        val sheet = fifth(basis)
        val battle = CampaignBattle(catalog, DicePort { faces.removeFirst() })
        faces.addAll(if (basis == ClassBasis.FIGHTER) listOf(20, 19, 1) else listOf(20, 1))
        val started = battle.start(sheet, ActorRuntimeState.fresh(sheet), 30)
        faces.add(1)
        val first = battle.act(sheet, started.journal, BattleOrder.STRIKE)
        assertEquals(0, left(first.frame, Pool.ACTION))
        assertEquals(false, first.view["canAct"])
        assertTrue(BattleOrder.STRIKE.name in legal(first))
        val log = trialJson.readValue(trialJson.writeValueAsBytes(first.journal), BattleJournal::class.java)
        val restored = battle.resume(sheet, log)
        assertEquals(first.frame, restored.frame)
        assertEquals(first.actor, restored.actor)
        assertEquals(first.view, restored.view)
        faces.add(1)
        val second = battle.act(sheet, log, BattleOrder.STRIKE)
        assertFalse(BattleOrder.STRIKE.name in legal(second))
        assertThrows(IllegalArgumentException::class.java) { battle.act(sheet, second.journal, BattleOrder.STRIKE) }
        assertTrue(faces.isEmpty())
    }

    @ParameterizedTest
    @CsvSource("ART_DEX_DIE,STRIKE", "STRIKE,ART_STR_DIE")
    fun partyMonkMaySwitchBetweenMartialArtsAndOrdinaryStrikeWithoutAnotherAction(firstKind: String, secondKind: String) {
        val sheet = fifth(ClassBasis.MONK)
        val actions = actions(sheet)
        faces.addAll(listOf(1, 1))
        val first = actions.apply(frame(sheet), "$firstKind:${firstResident.raw}")
        assertEquals(listOf(20), thrown)
        assertTrue("STRIKE:${secondResident.raw}" in actions.legal(first))
        assertTrue("ART_STR_DIE:${secondResident.raw}" in actions.legal(first))
        val second = actions.apply(first, "$secondKind:${secondResident.raw}")
        assertEquals(0, left(second, Pool.ACTION))
        assertFalse(actions.legal(second).any { it.startsWith("ART_") || it.startsWith("STRIKE:") })
        assertEquals(1, left(second, Pool.BONUS_ACTION))
        assertTrue(actions.legal(second).any { it.startsWith("BONUS_") })
        assertTrue(faces.isEmpty())
    }

    @Test
    fun partySurgeAfterFirstAttackPreservesContinuationAndCannotGrantAFifthAttack() {
        val sheet = fifth(ClassBasis.FIGHTER)
        val actions = actions(sheet)
        faces.addAll(listOf(1, 1, 1, 1))
        val first = actions.apply(frame(sheet), "STRIKE:${firstResident.raw}")
        val surged = actions.apply(first, "ACTION_SURGE")
        assertEquals(first.state.attackTurn, surged.state.attackTurn)
        var after = surged
        repeat(3) { after = actions.apply(after, "STRIKE:${secondResident.raw}") }
        assertFalse(actions.legal(after).any { it.startsWith("STRIKE:") })
        assertEquals(0, left(after, Pool.ACTION))
        assertThrows(IllegalArgumentException::class.java) { actions.apply(after, "STRIKE:${firstResident.raw}") }
        assertTrue(faces.isEmpty())
    }

    @Test
    fun droppingOneTargetKeepsTheSecondAttackForAnotherLivingTarget() {
        val sheet = fifth(ClassBasis.FIGHTER)
        val actions = actions(sheet)
        val initial = frame(sheet).withUnit(firstResident) { unit ->
            unit.tweaked(actor = ActorStateCodec.restore(unit.actor.id, HitPoints(1), unit.actor.maxHp))
        }
        faces.add(12)
        val first = actions.apply(initial, "STRIKE:${firstResident.raw}")
        assertEquals(0, first.state.fighters.getValue(firstResident).actor.hp.value)
        assertFalse("STRIKE:${firstResident.raw}" in actions.legal(first))
        assertTrue("STRIKE:${secondResident.raw}" in actions.legal(first))
        faces.add(1)
        val second = actions.apply(first, "STRIKE:${secondResident.raw}")
        assertFalse(actions.legal(second).any { it.startsWith("STRIKE:") })
        assertTrue(faces.isEmpty())
    }

    @Test
    fun masteryAndVersatileWeaponChoicesShareOneAttackActionBudget() {
        val held = HeldWeapon("p1", "item:" + "d".repeat(32), "weapon:longsword", "STR")
        val sheet = fifth(ClassBasis.FIGHTER, held)
        val actions = actions(sheet)
        faces.addAll(listOf(1, 1))
        val first = actions.apply(frame(sheet), "SAP:${firstResident.raw}")
        assertTrue("WEAPON_2H:${secondResident.raw}" in actions.legal(first))
        val second = actions.apply(first, "WEAPON_2H:${secondResident.raw}")
        assertFalse(actions.legal(second).any { it.startsWith("SAP:") || it.startsWith("WEAPON") || it.startsWith("STRIKE:") })
        assertEquals(held, sheet.held)
        assertEquals(listOf(20, 20), thrown)
        assertEquals(0, left(second, Pool.ACTION))
    }
}
