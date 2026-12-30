package ai.aetherion.server

import ai.aetherion.domain.DifficultyClass
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.InitiativeRoll
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.TurnOrder
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class TabletopRuleProbeTest : CombatFixture() {
    @Test
    fun `poison hinders a check but not an unrelated save and two disadvantages still cancel against one advantage`() {
        val dc = DifficultyClass(12)
        val poisoned = fighter(source).tweaked(conditions = setOf(Condition.POISONED))
        val state = initial(attacker = poisoned)
        faces.addAll(listOf(19, 2, 12, 14))
        val check = Effect.AbilityCheck(0, dc)
        assertEquals(2, state.step(check).test?.natural)
        val selfCheck = trigger.copy(target = source)
        assertEquals(12, state.step(Effect.SavingThrow(0, dc), selfCheck).test?.natural)
        val modifiers = listOf(Modifier.Advantage, Modifier.Disadvantage)
        val helped = fighter(source, modifiers = modifiers).tweaked(conditions = poisoned.conditions)
        assertEquals(14, initial(attacker = helped).step(check).test?.natural)
        assertEquals(listOf(20, 20, 20, 20), thrown)
    }

    @Test
    fun `a reaction spent before the first turn recharges on that actors turn only`() {
        val order = TurnOrder(listOf(InitiativeRoll(source, 16, 16), InitiativeRoll(target, 9, 9)))
        val action = Effect.OpenReactionWindow(damage(1), againstProvoker = true)
        val offered = initial().step(action)
        val resolved = engine.respond(offered, target, offered.version, true)
        assertEquals(29, resolved.fighters.getValue(source).actor.hp.value)
        assertEquals(30, resolved.victim.actor.hp.value)
        val earlier = order.startTurn(resolved, 30.0)
        assertEquals(0, earlier.victim.resources.getValue(reaction).left)
        assertThrows(IllegalArgumentException::class.java) { earlier.step(action) }
        val own = order.advance().startTurn(earlier, 30.0)
        assertEquals(1, own.victim.resources.getValue(reaction).left)
    }
}
