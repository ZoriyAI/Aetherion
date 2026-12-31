package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.Point3
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class AttackHelpAdmissionTest {
    private val f = AttackHelpFixture

    @Test
    fun `help spends one ordinary action and grants any ally the next attack`() {
        val state = f.state()
        assertTrue(state.canHelpAttack(f.helper, f.enemy, f.side))
        val helped = f.helped(state)
        assertEquals(0, helped.fighters.getValue(f.helper).resources[Resource(Pool.ACTION)]?.left)
        assertEquals(state.version + 1, helped.version)
        assertTrue(helped.hasAttackHelp(f.ally, f.enemy))
        assertFalse(helped.hasAttackHelp(f.helper, f.enemy))
        assertEquals(setOf(AttackHelp(f.helper, f.enemy, f.side)), helped.attackHelp)
    }

    @Test
    fun `enemy must be within five feet of helper and outside the exact team`() {
        val state = f.state()
        assertFalse(state.canHelpAttack(f.helper, f.ally, f.side))
        val distant = f.relocate(state, f.enemy, Point3(10.0, 0.0, 0.0))
        assertFalse(distant.canHelpAttack(f.helper, f.enemy, f.side))
        assertThrows(IllegalArgumentException::class.java) { f.helped(distant) }
        assertTrue(state.canHelpAttack(f.helper, f.enemy, f.side))
    }

    @Test
    fun `unknown participants missing helper and allied target are rejected before payment`() {
        val state = f.state()
        val unknown = ActorId("unknown-help-actor")
        assertFalse(state.canHelpAttack(f.helper, f.enemy, setOf(f.ally)))
        assertFalse(state.canHelpAttack(f.helper, f.enemy, setOf(f.helper)))
        assertFalse(state.canHelpAttack(f.helper, f.enemy, f.side + unknown))
        assertFalse(state.canHelpAttack(unknown, f.enemy, f.side))
        assertFalse(state.canHelpAttack(f.helper, unknown, f.side))
        assertFalse(state.canHelpAttack(f.helper, f.enemy, f.side + f.enemy))
        assertEquals(1, state.fighters.getValue(f.helper).resources[Resource(Pool.ACTION)]?.left)
    }

    @Test
    fun `only the active able helper can spend the action and a repeated command cannot pay twice`() {
        val state = f.state()
        val enemyTurn = f.start(state, f.enemy)
        assertFalse(enemyTurn.canHelpAttack(f.helper, f.enemy, f.side))
        val unable = DefensiveActionFixture.condition(state, Condition.INCAPACITATED, true)
        assertFalse(unable.canHelpAttack(f.helper, f.enemy, f.side))
        val helped = f.helped(state)
        assertFalse(helped.canHelpAttack(f.helper, f.enemy, f.side))
        assertThrows(IllegalArgumentException::class.java) { f.helped(helped) }
        val recharged = helped.replace(helped.fighters.getValue(f.helper).adjust(Resource(Pool.ACTION), 1, false))
        assertFalse(recharged.canHelpAttack(f.helper, f.enemy, f.side))
    }

    @Test
    fun `snapshot rejects missing participants and duplicate helper target evidence`() {
        val state = f.state()
        assertThrows(IllegalArgumentException::class.java) {
            state.copy(attackHelp = setOf(AttackHelp(f.helper, ActorId("missing"), f.side)))
        }
        val id = ActorId("another-ally")
        val unit = state.fighters.getValue(f.ally)
        val other = unit.copy(actor = ActorStateCodec.restore(id, unit.actor.hp, unit.actor.maxHp))
        val expanded = state.copy(fighters = state.fighters + (id to other))
        assertThrows(IllegalArgumentException::class.java) {
            expanded.copy(attackHelp = setOf(AttackHelp(f.helper, f.enemy, f.side), AttackHelp(f.helper, f.enemy, f.side + id)))
        }
        assertThrows(IllegalArgumentException::class.java) {
            AttackHelp(f.helper, f.enemy, setOf(f.helper))
        }
    }
}
