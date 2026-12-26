package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class LongRestInterruptionTest : LongRestFixture() {
    @Test
    fun `each interruption keeps accumulated time adds an hour and resets short rest segment`() {
        var rest = start().sleep(60).interrupt(owner, LongRestInterruption.INITIATIVE)
        assertTrue(rest.shortRest != null)
        rest = rest.resume(owner, rest.progress.now).sleep(30).interrupt(owner, LongRestInterruption.DAMAGE)
        assertNull(rest.shortRest)
        assertEquals(90, rest.progress.asleep)
        assertEquals(600L, rest.progress.requiredMinutes)
        rest = rest.resume(owner, rest.progress.now).sleep(390)
        assertThrows(IllegalArgumentException::class.java) { rest.done() }
        val result = rest.sleep(120).done()
        assertEquals(600, result.rest.progress.rested)
        assertEquals(profile.allHitDice, result.availableHitDice)
    }

    @Test
    fun `interruption benefit delegates single hit dice spending and all dice return on completion`() {
        val stopped = start().light(60).interrupt(owner, LongRestInterruption.NON_CANTRIP)
        val spent = stopped.spend(owner, d10, DicePort { 5 })
        assertEquals(10, spent.rest.combatant.actor.hp.value)
        assertEquals(7, spent.spend.recovered.value)
        assertEquals(listOf(d8), spent.rest.availableHitDice)
        assertThrows(IllegalArgumentException::class.java) { spent.rest.spend(owner, d10, DicePort { 1 }) }
        val result = spent.rest.resume(owner, spent.rest.progress.now).sleep(480).done()
        assertEquals(profile.allHitDice, result.availableHitDice)
    }

    @Test
    fun `all interruption triggers prevent completion until an immediate resume`() {
        for (cause in LongRestInterruption.entries) {
            val ends = if (cause == LongRestInterruption.HOUR_OF_EXERTION) RestMinute(540) else RestMinute(480)
            val stopped = start().sleep(480).interrupt(owner, cause, ends)
            assertThrows(IllegalArgumentException::class.java) { stopped.done() }
            assertThrows(IllegalArgumentException::class.java) { stopped.resume(owner, RestMinute(ends.value + 1)) }
            assertEquals(540, stopped.resume(owner, ends).sleep(60).done().rest.progress.rested)
        }
        assertThrows(IllegalArgumentException::class.java) {
            start().interrupt(owner, LongRestInterruption.HOUR_OF_EXERTION, RestMinute(59))
        }
        assertNull(start().sleep(59).interrupt(owner, LongRestInterruption.INITIATIVE).shortRest)
    }

    @Test
    fun `one eligible exhaustion level ends while food water blocked sources and poison remain`() {
        val hungry = ConditionInstance(Condition.EXHAUSTION, ActorId("hunger"), 1)
        val thirsty = ConditionInstance(Condition.EXHAUSTION, ActorId("thirst"), 2)
        val tired = ConditionInstance(Condition.EXHAUSTION, owner, 3)
        val victim = unit().applyInstance(hungry).applyInstance(thirsty).applyInstance(tired)
            .applyInstance(ConditionInstance(Condition.POISONED, ActorId("poison"), 4))
        val rest = start(victim).sleep(480)
        val result = rest.finish(owner, rest.progress.now, LongRestRecovery(setOf(tired))).combatant
        assertEquals(setOf(hungry, thirsty), result.instancesOf(Condition.EXHAUSTION))
        assertTrue(Condition.POISONED in result.conditions)
        assertEquals(3, rest.done().combatant.exhaustionLevel)
        assertThrows(IllegalArgumentException::class.java) {
            rest.finish(owner, rest.progress.now, LongRestRecovery(setOf(ConditionInstance(Condition.EXHAUSTION, owner, 99))))
        }
    }

    @Test
    fun `other actor and stale time cannot progress or claim recovery`() {
        val rest = start().sleep(480)
        assertThrows(IllegalArgumentException::class.java) { rest.finish(ActorId("stranger"), rest.progress.now, noExhaustion) }
        assertThrows(IllegalArgumentException::class.java) { rest.finish(owner, RestMinute(481), noExhaustion) }
        assertThrows(IllegalArgumentException::class.java) { rest.advance(ActorId("stranger"), LongRestActivity.SLEEP, RestMinutes(1)) }
        assertEquals(480, rest.progress.rested)
    }
}
