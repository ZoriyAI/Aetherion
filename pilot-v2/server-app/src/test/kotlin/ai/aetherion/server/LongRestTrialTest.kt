package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.LongRestPhase
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class LongRestTrialTest : SituationTrialFixture() {
    private val noRoll = DicePort { error("Replay or rejected command must not roll") }
    private val setup = LongRestSetup(
        "p1", 3, 10, 14, 10, listOf(8, 8, 6), listOf(8), 5,
        listOf(LongRestSlot(1, 2, 3, 0)), listOf(LongRestPool(Pool.RAGE, 0, 3)),
        setOf(Condition.POISONED, Condition.EXHAUSTION), 0, null,
    )
    private fun order(choice: LongRestChoice, value: Long, recover: Boolean = false) = LongRestOrder(choice, value, recover)

    @Test
    fun `reopen an interrupted rest spend once and complete without rerolling`() {
        spendBeforeRestart()
        useStore { db ->
            val trial = LongRestTrial(db, pin, noRoll)
            val restored = trial.read(base)
            assertEquals(3L, restored.revision)
            assertEquals(LongRestPhase.INTERRUPTED, restored.rest.progress.phase)
            assertEquals(4, restored.last?.face)
            assertThrows(IllegalArgumentException::class.java) { trial.choose(base, 2, seat, order(LongRestChoice.SPEND, 8)) }
            trial.choose(base, 3, seat, order(LongRestChoice.RESUME, 60))
            trial.choose(base, 4, seat, order(LongRestChoice.SLEEP, 480))
            val complete = trial.choose(base, 5, seat, order(LongRestChoice.FINISH, 540))
            assertEquals(LongRestPhase.COMPLETED, complete.rest.progress.phase)
            assertEquals(14, complete.rest.combatant.actor.hp.value)
            assertEquals(0, complete.rest.combatant.actor.tempHp.value)
            assertEquals(listOf(8, 8, 6), complete.rest.availableHitDice.map { it.value })
            assertEquals(0, complete.rest.combatant.actor.slots.single().used.value)
            assertEquals(1, complete.rest.combatant.exhaustionLevel)
            assertEquals(true, Condition.POISONED in complete.rest.combatant.conditions)
        }
        useStore { db ->
            val trial = LongRestTrial(db, pin, noRoll)
            assertEquals(6L, trial.read(base).revision)
            assertEquals(14, trial.read(base).rest.combatant.actor.maxHp.value)
            assertThrows(IllegalArgumentException::class.java) { trial.choose(base, 6, seat, order(LongRestChoice.FINISH, 540)) }
        }
    }

    private fun spendBeforeRestart() {
        useStore { db ->
            val trial = LongRestTrial(db, pin, DicePort { 4 })
            trial.start(base, setup)
            trial.choose(base, 0, seat, order(LongRestChoice.LIGHT, 60))
            trial.choose(base, 1, seat, order(LongRestChoice.INITIATIVE, 60))
            val spent = trial.choose(base, 2, seat, order(LongRestChoice.SPEND, 8))
            assertEquals(7, spent.rest.combatant.actor.hp.value)
            assertEquals(4, spent.last?.face)
            assertEquals(emptyList<Int>(), spent.rest.availableHitDice.map { it.value })
        }
    }

    @Test
    fun `failed time owner and invalid dice preserve stored revision`() = useStore { db ->
        val trial = LongRestTrial(db, pin, noRoll)
        trial.start(base, setup)
        assertThrows(IllegalArgumentException::class.java) { trial.choose(base, 0, seat, order(LongRestChoice.FINISH, 0)) }
        assertThrows(IllegalArgumentException::class.java) { trial.choose(base, 0, ActorId("p2"), order(LongRestChoice.SLEEP, 480)) }
        assertThrows(IllegalArgumentException::class.java) { trial.choose(base, 0, seat, order(LongRestChoice.LIGHT, 121)) }
        assertEquals(0L, trial.read(base).revision)
        trial.choose(base, 0, seat, order(LongRestChoice.LIGHT, 60))
        trial.choose(base, 1, seat, order(LongRestChoice.DAMAGE, 60))
        assertThrows(IllegalArgumentException::class.java) {
            LongRestTrial(db, pin, DicePort { 9 }).choose(base, 2, seat, order(LongRestChoice.SPEND, 8))
        }
        assertEquals(2L, trial.read(base).revision)
        assertEquals(3, trial.read(base).rest.combatant.actor.hp.value)
    }

    @Test
    fun `all asleep completion and exact cooldown survive typed reconstruction`() = useStore { db ->
        val trial = LongRestTrial(db, pin, noRoll)
        trial.start(base, setup)
        trial.choose(base, 0, seat, order(LongRestChoice.SLEEP, 480))
        val result = trial.choose(base, 1, seat, order(LongRestChoice.FINISH, 480, true))
        assertEquals(0, result.rest.combatant.exhaustionLevel)
        assertThrows(IllegalArgumentException::class.java) {
            trial.start(ai.aetherion.domain.CampaignId("too-early"), setup.copy(startedAt = 1439, lastCompletedAt = 480))
        }
        val next = trial.start(ai.aetherion.domain.CampaignId("next-rest"), setup.copy(startedAt = 1440, lastCompletedAt = 480))
        assertEquals(1440L, next.rest.progress.now.value)
    }
}
