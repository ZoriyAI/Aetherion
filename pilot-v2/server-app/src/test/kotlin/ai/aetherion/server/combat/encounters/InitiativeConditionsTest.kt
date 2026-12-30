package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.Point3
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Counter
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.InitiativeEntry
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.TurnOrder
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class InitiativeConditionsTest : CombatFixture() {
    @Test
    fun `surprise selects the lesser face and never skips the player while identical monsters roll together`() {
        val other = ActorId("third")
        val state = initial().let { it.copy(fighters = it.fighters + (other to fighter(other))) }
        val roster = listOf(
            InitiativeEntry(source, 3, surprised = true),
            InitiativeEntry(target, 2, group = "same"),
            InitiativeEntry(other, 2, group = "same"),
        )
        val queue = ArrayDeque(listOf(19, 5, 10))
        val order = TurnOrder.roll(roster, state, DicePort { queue.removeFirst() })
        assertTrue(queue.isEmpty())
        assertEquals(listOf(target, other, source), order.entries.map { it.actor })
        assertEquals(listOf(12, 12, 8), order.entries.map { it.total })
        assertEquals(source, order.advance().advance().current)
        assertEquals(2, order.advance().advance().advance().round)
    }

    @Test
    fun `ties use supplied table order and advantage cancels surprise`() {
        val actor = fighter(source).tweaked(conditions = setOf(Condition.INVISIBLE))
        val input = listOf(InitiativeEntry(target, 2), InitiativeEntry(source, 2, surprised = true))
        val queue = ArrayDeque(listOf(10, 10))
        val order = TurnOrder.roll(input, initial(attacker = actor), DicePort { queue.removeFirst() })
        assertEquals(target, order.current)
        assertEquals(source, order.advance().current)
        assertTrue(queue.isEmpty())
    }

    @Test
    fun `validate roster before consuming entropy and recover only the current actor turn pools`() {
        val action = Resource(Pool.ACTION)
        val bonus = Resource(Pool.BONUS_ACTION)
        val focus = Resource(Pool.FOCUS)
        val resources = listOf(action, bonus, reaction, focus).associateWith { Counter(0, 1) }
        val unit = fighter(source).tweaked(movementLeft = 1.0, resources = resources)
        val state = initial(attacker = unit)
        val entries = listOf(InitiativeEntry(source, 3), InitiativeEntry(target, 1))
        assertThrows(IllegalArgumentException::class.java) {
            TurnOrder.roll(entries + entries.first(), state, DicePort { error("No die on bad roster") })
        }
        val order = TurnOrder.roll(entries, state, DicePort { 8 })
        val result = order.startTurn(state, 35.0)
        val current = result.fighters.getValue(source)
        assertEquals(35.0, current.movementLeft)
        assertEquals(listOf(1, 1, 1, 0), listOf(action, bonus, reaction, focus).map { current.resources.getValue(it).left })
        assertEquals(state.victim, result.victim)
        assertThrows(IllegalArgumentException::class.java) { order.startTurn(state, Double.NaN) }
    }

    @Test
    fun `prone advantage and helpless critical use actual distance including height`() {
        for (status in listOf(Condition.PARALYZED, Condition.UNCONSCIOUS)) {
            val near = strike(status, 5.0)
            assertTrue(near.success && near.critical && near.advantage)
            val far = strike(status, 5.001)
            assertTrue(far.success && !far.critical && far.advantage)
        }
        assertEquals(16, strike(Condition.PRONE, 5.0).natural)
        assertEquals(3, strike(Condition.PRONE, 6.0).natural)
        assertEquals(16, strike(Condition.RESTRAINED, 6.0).natural)
        assertEquals(16, strike(Condition.BLINDED, 6.0).natural)
    }

    @Test
    fun `debuff sources do not stack and never persist on another attack`() {
        for (status in listOf(Condition.POISONED, Condition.PRONE, Condition.BLINDED, Condition.RESTRAINED)) {
            val unit = fighter(source).tweaked(conditions = setOf(status))
            faces.addAll(listOf(19, 3))
            assertEquals(3, initial(attacker = unit).step(shot).test?.natural)
        }
        val attacker = fighter(source, modifiers = listOf(Modifier.Disadvantage)).tweaked(conditions = setOf(Condition.POISONED))
        val defender = fighter(target).tweaked(conditions = setOf(Condition.BLINDED))
        faces.add(12)
        val result = initial(defender, attacker).step(shot)
        assertEquals(12, result.test?.natural)
        assertEquals(attacker, result.fighters.getValue(source))
    }

    @Test
    fun `special detection negates invisibility and an incapacitated source cannot roll`() {
        assertEquals(3, strike(Condition.INVISIBLE, 5.0).natural)
        val hidden = fighter(target).tweaked(conditions = setOf(Condition.INVISIBLE))
        faces.add(14)
        val test = initial(hidden).step(shot.copy(path = shot.path.copy(attackerDetectsInvisible = true))).test
        assertEquals(14, test?.natural)
        assertFalse(requireNotNull(test).critical)
        val unable = fighter(source).tweaked(conditions = setOf(Condition.PARALYZED))
        assertThrows(IllegalArgumentException::class.java) { initial(attacker = unable).step(shot) }
    }

    private fun strike(status: Condition, height: Double): ai.aetherion.rules.TestResult {
        val victim = fighter(target).tweaked(point = Point3(0.0, 0.0, height), conditions = setOf(status))
        faces.addAll(listOf(3, 16))
        val result: CombatState = initial(victim).step(shot)
        assertTrue(faces.isEmpty())
        return requireNotNull(result.test)
    }
}
