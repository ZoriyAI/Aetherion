package ai.aetherion.rules

import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.Cover
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class AttackHelpEconomyTest {
    private val f = AttackHelpFixture

    @Test
    fun `Action Surge can pay for help and doing so forfeits unfinished attacks`() {
        val engine = f.engine()
        val first = ExtraAttack(CharacterLevel(5)).pay(f.state(), f.trigger, engine)
        val surged = ActionSurge(CharacterLevel(5)).use(first, f.helper)
        val helped = f.helped(surged)
        assertTrue(helped.hasAttackHelp(f.ally, f.enemy))
        assertFalse(helped.hasSurgeAction(f.helper))
        assertEquals(AttackTurn(), helped.attackTurn)
        assertEquals(0, helped.fighters.getValue(f.helper).resources[Resource(Pool.ACTION)]?.left)
        assertEquals(1, helped.fighters.getValue(f.helper).resources[Resource(Pool.BONUS_ACTION)]?.left)
    }

    @Test
    fun `a closed attack path rejects without spending pending help`() {
        val helped = f.helped()
        assertThrows(IllegalArgumentException::class.java) {
            f.engine().apply(helped, f.attack, Effect.AttackRoll(0, SightLine(Cover.TOTAL, false)))
        }
        assertTrue(helped.hasAttackHelp(f.ally, f.enemy))
    }

    @Test
    fun `pending reaction or concentration and an exhausted action prevent help`() {
        val state = f.state()
        val window = f.engine().apply(state, f.attack, Effect.OpenReactionWindow(Effect.Heal(1)))
        val spent = f.engine().spendNonMagicAction(state, f.trigger)
        for (blocked in listOf(window, state.copy(awaitingConcentration = f.attack), spent)) {
            assertFalse(blocked.canHelpAttack(f.helper, f.enemy, f.side))
            assertThrows(IllegalArgumentException::class.java) { f.helped(blocked) }
        }
    }

    @Test
    fun `help snapshots the caller team before later mutation`() {
        val side = f.side.toMutableSet()
        val helped = f.engine().helpAttack(f.state(), f.trigger, side)
        side.clear()
        assertTrue(helped.hasAttackHelp(f.ally, f.enemy))
        assertEquals(f.side, helped.attackHelp.single().side)
    }

    @Test
    fun `a surge cannot repeat the same helper target distraction or pay for a duplicate`() {
        val helped = f.helped()
        val surged = ActionSurge(CharacterLevel(5)).use(helped, f.helper)
        assertFalse(surged.canHelpAttack(f.helper, f.enemy, f.side))
        assertThrows(IllegalArgumentException::class.java) { f.helped(surged) }
        assertTrue(surged.hasSurgeAction(f.helper))
        assertEquals(1, surged.attackHelp.size)
    }
}
