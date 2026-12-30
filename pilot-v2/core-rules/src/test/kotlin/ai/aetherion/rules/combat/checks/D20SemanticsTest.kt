package ai.aetherion.rules

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import ai.aetherion.domain.RollKind
import ai.aetherion.domain.TurnId
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class D20SemanticsTest {
    private val fixture = D20Fixture()

    @Test
    fun `all single faces and ordered pairs distinguish attacks from ordinary checks and saves`() {
        fixture.assertCounts(emptyList(), 20, 1, 19)
        fixture.assertCounts(listOf(Modifier.Advantage), 400, 39, 399)
        fixture.assertCounts(listOf(Modifier.Disadvantage), 400, 1, 361)
    }

    @Test
    fun `advantage and disadvantage cancel without sampling a second die regardless of multiplicity`() {
        for (effects in listOf(
            listOf(Modifier.Advantage, Modifier.Disadvantage),
            listOf(Modifier.Advantage, Modifier.Advantage, Modifier.Disadvantage),
            listOf(Modifier.Disadvantage, Modifier.Disadvantage, Modifier.Advantage),
        )) {
            fixture.assertCounts(effects, 20, 1, 19)
        }
    }

    @Test
    fun `explicit automatic failure consumes neither d20 nor bonus dice`() {
        val rolls = CombatRolls(DicePort { error("Automatic failure must not sample dice") })
        val effects = listOf(Modifier.AutoFail, Modifier.Advantage, Modifier.BonusDie(DieSides(6)))
        for (kind in listOf(RollKind.ATTACK, RollKind.ABILITY_CHECK, RollKind.SAVING_THROW)) {
            val result = rolls.test(fixture.trigger, kind, 9, 10, fixture.roller, effects)
            assertTrue(result.automaticFailure)
            assertFalse(result.success)
            assertFalse(result.critical)
            assertNull(result.natural)
            assertNull(result.total)
        }
    }

    @Test
    fun `death saves adjudicate natural one and twenty separately through the existing health path`() {
        val fallen = fixture.roller.changeHealth(HealthChange.Damage(10))
        val state = CombatState(mapOf(fixture.owner to fallen))
        for ((bonus, expectedSuccesses) in listOf(0 to 11, 9 to 19, -11 to 1)) {
            assertEquals(expectedSuccesses, (1..20).count { assertDeathSave(state, bonus, it) })
        }
        assertEquals(0, fallen.actor.hp.value)
        assertEquals(DeathTrack(), fallen.death)
    }

    private fun assertDeathSave(state: CombatState, bonus: Int, face: Int): Boolean {
        val after = fixture.deathSave(state, bonus, face)
        val result = requireNotNull(after.test)
        val unit = after.fighters.getValue(fixture.owner)
        val success = face == 20 || face != 1 && face + bonus >= 10
        assertEquals(success, result.success)
        assertEquals(face, result.natural)
        assertEquals(face + bonus, result.total)
        assertFalse(result.critical)
        assertEquals(if (face == 20) 1 else 0, unit.actor.hp.value)
        assertEquals(expectedDeathTrack(face, success), unit.death)
        return result.success
    }

    private fun expectedDeathTrack(face: Int, success: Boolean): DeathTrack = when {
        face == 20 -> DeathTrack()
        face == 1 -> DeathTrack(failures = 2)
        success -> DeathTrack(successes = 1)
        else -> DeathTrack(failures = 1)
    }
}

private class D20Fixture {
    val owner = ActorId("d20-owner")
    val trigger = Trigger(owner, owner, TurnId("d20-turn"))
    val roller = Combatant(
        ActorStateCodec.restore(owner, HitPoints(10), HitPoints(10)),
        ArmorClass(12),
        Point3(0.0, 0.0, 0.0),
        30.0,
    )

    fun assertCounts(effects: List<Modifier>, samples: Int, hardHits: Int, easyHits: Int) {
        for (kind in listOf(RollKind.ATTACK, RollKind.ABILITY_CHECK, RollKind.SAVING_THROW)) {
            val hard = outcomes(kind, 0, 21, effects)
            val easy = outcomes(kind, 9, 10, effects)
            val attack = kind == RollKind.ATTACK
            assertEquals(samples, hard.size)
            assertEquals(samples, easy.size)
            assertEquals(if (attack) hardHits else 0, hard.count { it.success })
            assertEquals(if (attack) easyHits else samples, easy.count { it.success })
            assertTrue(hard.all { it.success == (attack && it.natural == 20) })
            assertTrue(easy.all { it.success == (!attack || it.natural != 1) })
        }
    }

    private fun outcomes(kind: RollKind, bonus: Int, target: Int, effects: List<Modifier>): List<TestResult> {
        val advantage = Modifier.Advantage in effects && Modifier.Disadvantage !in effects
        val disadvantage = Modifier.Disadvantage in effects && Modifier.Advantage !in effects
        val faces = if (advantage || disadvantage) {
            (1..20).flatMap { a -> (1..20).map { b -> listOf(a, b) } }
        } else {
            (1..20).map { listOf(it) }
        }
        return faces.map { sequence -> roll(kind, bonus, target, effects, sequence) }
    }

    private fun roll(kind: RollKind, bonus: Int, target: Int, effects: List<Modifier>, sequence: List<Int>): TestResult {
        val advantage = Modifier.Advantage in effects && Modifier.Disadvantage !in effects
        val disadvantage = Modifier.Disadvantage in effects && Modifier.Advantage !in effects
        val pending = ArrayDeque(sequence)
        val rolls = CombatRolls(
            DicePort {
                assertEquals(DieSides(20), it)
                pending.removeFirst()
            },
        )
        val result = rolls.test(trigger, kind, bonus, target, roller, effects)
        val selected = if (advantage) {
            sequence.max()
        } else if (disadvantage) {
            sequence.min()
        } else {
            sequence.first()
        }
        assertTrue(pending.isEmpty())
        assertEquals(selected, result.natural)
        assertEquals(selected + bonus, result.total)
        assertEquals(advantage, result.advantage)
        assertEquals(disadvantage, result.disadvantage)
        assertEquals(kind == RollKind.ATTACK && selected == 20, result.critical)
        assertEquals(kind == RollKind.ATTACK && selected == 20, result.automaticHit)
        assertFalse(result.automaticFailure)
        return result
    }

    fun deathSave(state: CombatState, bonus: Int, face: Int): CombatState {
        var calls = 0
        val checks = CombatChecks(
            CombatRolls(
                DicePort {
                    assertEquals(DieSides(20), it)
                    calls++
                    face
                },
            ),
        )
        val after = checks.resolve(state, trigger, Effect.DeathSave(bonus))
        assertEquals(1, calls)
        return after
    }
}
