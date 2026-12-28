package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CharacterLevel
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Point3
import ai.aetherion.domain.RollKind
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal open class BardicInspirationFixture : LongRestFixture() {
    protected val bard = TimedMasteryFixture.first
    protected val listener = TimedMasteryFixture.target
    protected val other = TimedMasteryFixture.second
    protected val pool = Resource(Pool.BARDIC_INSPIRATION)
    protected val bonus = Resource(Pool.BONUS_ACTION)
    protected val feature = BardicInspiration(CharacterLevel(5), 3)
    protected val trigger = TimedMasteryFixture.trigger(bard, listener)
    protected val engine = TimedMasteryFixture.engine()

    protected fun state(): CombatState {
        val base = TimedMasteryFixture.state()
        val source = base.fighters.getValue(bard)
        return TimedMasteryFixture.start(base.replace(source.copy(resources = source.resources + (bonus to Counter(1, 1)))), bard)
    }

    protected fun grant(state: CombatState = state(), now: Long = 100, audible: Boolean = true, turn: ActorId? = bard) =
        feature.grant(engine, state, trigger, now, audible, turn)
}

internal class BardicInspirationGrantTest : BardicInspirationFixture() {
    @Test
    fun grantSpendsOneUseAndBonusActionAndRecordsRecipientAndExpiry() {
        val before = state()
        val result = grant(before)
        val source = result.state.fighters.getValue(bard)
        assertEquals(Counter(2, 3), source.resources[pool])
        assertEquals(Counter(0, 1), source.resources[bonus])
        assertEquals(Counter(1, 1), source.resources[Resource(Pool.REACTION)])
        assertEquals(before.fighters[listener], result.state.fighters[listener])
        assertEquals(BardicDie(bard, listener, DieSides(8), 3700), result.die)
        assertTrue(result.die.availableTo(listener, 3699))
        assertFalse(result.die.availableTo(listener, 3700))
        assertFalse(result.die.availableTo(bard, 100))
        assertFalse(result.die.availableTo(listener, -1))
        assertThrows(IllegalArgumentException::class.java) { grant(result.state) }
    }

    @Test
    fun grantChecksRangeSightParticipantsStockAndPendingDecisions() {
        val base = state()
        val source = base.fighters.getValue(bard)
        val target = base.fighters.getValue(listener)
        val atLimit = base.replace(target.copy(point = Point3(60.0, 0.0, 0.0)))
        assertEquals(listener, grant(atLimit).die.recipient)
        val outOfRange = base.replace(target.copy(point = Point3(65.0, 0.0, 0.0)))
        val empty = base.replace(source.copy(resources = source.resources + (pool to Counter(0, 3))))
        val wrongMaximum = base.replace(source.copy(resources = source.resources + (pool to Counter(2, 2))))
        val incapacitated = base.replace(source.copy(conditions = setOf(Condition.INCAPACITATED)))
        val dead = base.replace(target.update(hp = 0, track = DeathTrack(dead = true)))
        val noBonus = base.replace(source.copy(resources = source.resources + (bonus to Counter(0, 1))))
        for (invalid in listOf(
            outOfRange,
            empty,
            wrongMaximum,
            incapacitated,
            dead,
            noBonus,
            base.copy(awaitingConcentration = trigger),
            base.copy(window = Reaction(trigger, base.version, Effect.Heal(1), 1)),
        )) {
            assertThrows(IllegalArgumentException::class.java) { grant(invalid) }
        }
        assertThrows(IllegalArgumentException::class.java) { grant(base, audible = false) }
        assertThrows(IllegalArgumentException::class.java) { grant(base, now = -1) }
        assertThrows(IllegalArgumentException::class.java) { grant(base, turn = other) }
        assertThrows(IllegalArgumentException::class.java) {
            feature.grant(engine, base, trigger.copy(target = bard), 100, true, bard)
        }
    }

    @Test
    fun outsideTurnGrantDoesNotSpendBonusAction() {
        val base = state().copy(timedMasteries = TimedMasteries())
        val result = grant(base, turn = null)
        assertEquals(Counter(2, 3), result.state.fighters.getValue(bard).resources[pool])
        assertEquals(Counter(1, 1), result.state.fighters.getValue(bard).resources[bonus])
    }
}

internal class BardicInspirationRollTest : BardicInspirationFixture() {
    @Test
    fun classLevelSetsDieAndCharismaSetsMinimumOneUse() {
        val levels = mapOf(1 to 6, 4 to 6, 5 to 8, 9 to 8, 10 to 10, 14 to 10, 15 to 12, 20 to 12)
        for ((level, sides) in levels) {
            val rule = BardicInspiration(CharacterLevel(level), 4)
            assertEquals(DieSides(sides), rule.sides)
            assertEquals(4, rule.maximum)
        }
        for (modifier in listOf(-5, -1, 0, 1)) {
            assertEquals(1, BardicInspiration(CharacterLevel(1), modifier).maximum)
        }
        assertThrows(IllegalArgumentException::class.java) { BardicInspiration(CharacterLevel(1), -6) }
    }

    @Test
    fun failedTestsUseOneDieAndKeepTheOriginalD20AndTrigger() {
        val die = grant().die
        for (kind in RollKind.entries) {
            val rollTrigger = if (kind == RollKind.ATTACK || kind == RollKind.ABILITY_CHECK) {
                trigger.copy(source = listener, target = other)
            } else {
                trigger.copy(target = listener)
            }
            val failed = TestResult(rollTrigger, kind, 10, 10, 15, false)
            val calls = mutableListOf<DieSides>()
            val result = feature.roll(
                die,
                listener,
                100,
                failed,
                DicePort {
                    calls.add(it)
                    5
                },
            )
            assertEquals(listOf(DieSides(8)), calls)
            assertEquals(5, result.face)
            assertEquals(failed.copy(total = 15, success = true), result.test)
        }
    }

    @Test
    fun naturalOneRemainsAnAttackOrDeathSaveFailureButCanPassAnAbilityCheck() {
        val die = grant().die
        for (kind in listOf(RollKind.ATTACK, RollKind.DEATH_SAVE, RollKind.ABILITY_CHECK)) {
            val rollTrigger = if (kind == RollKind.ATTACK || kind == RollKind.ABILITY_CHECK) {
                trigger.copy(source = listener, target = other)
            } else {
                trigger.copy(target = listener)
            }
            val failed = TestResult(rollTrigger, kind, 1, 1, 5, false)
            val result = feature.roll(die, listener, 100, failed, DicePort { 4 })
            assertEquals(5, result.test.total)
            assertEquals(kind == RollKind.ABILITY_CHECK, result.test.success)
            assertEquals(1, result.test.natural)
        }
    }

    @Test
    fun invalidDecisionsRejectBeforeRollingAndDiceFacesAreChecked() {
        val die = grant().die
        val failed = TestResult(trigger.copy(source = listener, target = other), RollKind.ABILITY_CHECK, 10, 10, 15, false)
        val never = DicePort { error("Ineligible decision must not roll") }
        for (invalid in listOf(
            failed.copy(success = true), failed.copy(automaticFailure = true),
            failed.copy(natural = null), failed.copy(natural = 21), failed.copy(total = null),
            failed.copy(targetNumber = null), failed.copy(trigger = trigger), failed.copy(total = 15),
            failed.copy(kind = RollKind.ATTACK, natural = 20, total = 20, targetNumber = 25),
        )) {
            assertThrows(IllegalArgumentException::class.java) { feature.roll(die, listener, 100, invalid, never) }
        }
        assertThrows(IllegalArgumentException::class.java) { feature.roll(die, other, 100, failed, never) }
        assertThrows(IllegalArgumentException::class.java) { feature.roll(die, listener, 3700, failed, never) }
        for (face in listOf(0, 9)) {
            assertThrows(IllegalArgumentException::class.java) { feature.roll(die, listener, 100, failed, DicePort { face }) }
        }
    }
}

internal class BardicInspirationRestTest : BardicInspirationFixture() {
    @Test
    fun onlyCompletedLongRestRestoresBardicUses() {
        val actor = unit().copy(resources = unit().resources + (pool to Counter(0, 3)))
        val interrupted = start(actor).light(60).interrupt(owner, LongRestInterruption.DAMAGE)
        assertEquals(Counter(0, 3), feature.uses(interrupted.combatant))
        val finished = interrupted.resume(owner, interrupted.progress.now).sleep(480).done()
        assertEquals(Counter(3, 3), feature.uses(finished.combatant))
    }
}
