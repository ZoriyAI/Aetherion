package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class AttackHelpLifecycleTest {
    private val f = AttackHelpFixture

    @Test
    fun `help survives other turns and expires exactly when helper starts next turn`() {
        val allyTurn = f.start(f.helped(), f.ally)
        assertTrue(allyTurn.hasAttackHelp(f.ally, f.enemy))
        val enemyTurn = f.start(allyTurn, f.enemy)
        assertTrue(enemyTurn.hasAttackHelp(f.ally, f.enemy))
        assertTrue(f.start(enemyTurn, f.helper).attackHelp.isEmpty())
    }

    @Test
    fun `a declined reaction preserves help and accepted opportunity attack spends it`() {
        val helped = f.helped()
        val provocation = f.attack.copy(source = f.enemy, target = f.ally)
        val engine = f.engine(2, 19)
        val pending = engine.apply(helped, provocation, Effect.OpenReactionWindow(Effect.AttackRoll(0, f.clear), true))
        val declined = engine.respond(pending, f.ally, pending.version, false)
        assertTrue(declined.hasAttackHelp(f.ally, f.enemy))
        val accepted = engine.respond(pending, f.ally, pending.version, true)
        assertTrue(requireNotNull(accepted.test).advantage)
        assertEquals(0, accepted.fighters.getValue(f.ally).resources[Resource(Pool.REACTION)]?.left)
        assertTrue(accepted.attackHelp.isEmpty())
    }

    @Test
    fun `multiple helpers grant two dice once and all matching help is consumed`() {
        val state = withSecondHelper()
        assertEquals(2, state.attackHelp.size)
        val result = f.roll(state, f.attack, 2, 19)
        assertEquals(19, result.test?.natural)
        assertTrue(result.attackHelp.isEmpty())
    }

    @Test
    fun `each helper expires independently and can never benefit from their own help`() {
        val state = withSecondHelper()
        val remaining = f.start(state, f.helper)
        assertEquals(1, remaining.attackHelp.size)
        assertTrue(remaining.hasAttackHelp(f.ally, f.enemy))
        assertFalse(remaining.hasAttackHelp(ActorId("second-helper"), f.enemy))
    }

    private fun withSecondHelper(): CombatState {
        val id = ActorId("second-helper")
        val base = f.state()
        val unit = base.fighters.getValue(f.helper)
        val second = unit.copy(actor = ActorStateCodec.restore(id, unit.actor.hp, unit.actor.maxHp))
        val state = f.helped(base.copy(fighters = base.fighters + (id to second)))
        return f.engine().helpAttack(f.start(state, id), f.trigger.copy(source = id), setOf(id, f.ally))
    }
}
