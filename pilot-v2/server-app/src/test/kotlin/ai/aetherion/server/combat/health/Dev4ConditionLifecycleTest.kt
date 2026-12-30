package ai.aetherion.server

import ai.aetherion.domain.DieSides
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.Feet
import ai.aetherion.domain.Point3
import ai.aetherion.rules.Condition
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Effect
import ai.aetherion.rules.InitiativeEntry
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.TurnOrder
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class Dev4ConditionLifecycleTest : CombatFixture() {
    @Test
    fun `zero hp unconsciousness persists through stabilization and temp hp and waking leaves prone`() {
        val fallen = initial().step(damage(30))
        val unconscious = Condition.UNCONSCIOUS
        assertTrue(unconscious in fallen.victim.conditions)
        assertTrue(Condition.PRONE in fallen.victim.conditions)
        faces.addAll(listOf(12, 13, 14))
        val stable = (1..3).fold(fallen) { state, _ -> state.step(Effect.DeathSave(0), self) }
        assertTrue(stable.victim.death.stable)
        val temp = stable.step(Effect.GrantTempHp(4, false)).step(Effect.Heal(0))
        assertTrue(unconscious in temp.victim.conditions)
        val awake = temp.step(Effect.Heal(1)).victim
        assertFalse(unconscious in awake.conditions)
        assertTrue(Condition.PRONE in awake.conditions)
        assertFalse(awake.unableToAct)
        assertTrue(unconscious in fallen.victim.conditions)
    }

    @Test
    fun `dying by failed saves and by damage both end the hp based unconscious state`() {
        val fallen = initial().step(damage(30))
        faces.addAll(listOf(1, 3))
        val failedTwice = fallen.step(Effect.DeathSave(0), self)
        val failedSave = failedTwice.step(Effect.DeathSave(0), self)
        val damaged = failedTwice.step(damage(1))
        assertTrue(failedSave.victim.death.dead)
        assertFalse(Condition.UNCONSCIOUS in failedSave.victim.conditions)
        assertEquals(damaged.victim.conditions, failedSave.victim.conditions)
    }

    @Test
    fun `only hp caused unconsciousness ends with hp recovery`() {
        val asleep = initial().step(Effect.ApplyCondition(Condition.UNCONSCIOUS))
        assertTrue(Condition.UNCONSCIOUS in asleep.step(Effect.Heal(2)).victim.conditions)
        val restored = asleep.step(damage(30)).step(Effect.Heal(1))
        assertTrue(Condition.UNCONSCIOUS in restored.victim.conditions)
        val fallen = initial().step(damage(30))
        faces.add(20)
        val awake = fallen.step(Effect.DeathSave(0), self).victim
        assertTrue(Condition.PRONE in awake.conditions)
        assertFalse(Condition.UNCONSCIOUS in awake.conditions)
        assertEquals(1, awake.actor.hp.value)
    }

    @Test
    fun `attack on fallen actor within five feet causes critical failures before a death save`() {
        val fallen = initial().step(damage(30))
        faces.addAll(listOf(15, 5, 2, 3))
        val result = fallen.step(shot).step(hit)
        assertEquals(2, result.victim.death.failures)
        assertEquals(listOf(20, 20, 8, 8), thrown)
        assertFalse(Condition.UNCONSCIOUS in initial().step(damage(60)).victim.conditions)
    }

    @Test
    fun `crawl and difficult ground are additive while forced movement spends nothing`() {
        val prone = initial().step(Effect.ApplyCondition(Condition.PRONE))
        val point = Point3(10.0, 0.0, 0.0)
        assertEquals(10.0, prone.step(Effect.MoveActor(point)).victim.movementLeft)
        assertEquals(0.0, prone.step(Effect.MoveActor(point, true)).victim.movementLeft)
        assertEquals(30.0, prone.step(Effect.ForcedMovement(point, Feet(10))).victim.movementLeft)
        assertThrows(IllegalArgumentException::class.java) { prone.step(Effect.MoveActor(point.copy(x = 11.0), true)) }
        assertEquals(30.0, prone.victim.movementLeft)
    }

    @Test
    fun `poison affects either check participant and cancels advantage but not a saving throw`() {
        val poison = setOf(Condition.POISONED)
        val attacker = fighter(source).tweaked(conditions = poison)
        val defender = fighter(target).tweaked(conditions = poison)
        val state = initial(defender, attacker)
        faces.addAll(listOf(18, 2, 19, 5, 15, 4, 13, 11))
        val ability = Effect.AbilityCheck(1, DifficultyClass(10))
        assertEquals(2, state.step(ability).test?.natural)
        val contest = requireNotNull(state.step(Effect.ContestedCheck(0, 0)).test)
        assertEquals(6, contest.targetNumber)
        assertEquals(4, contest.natural)
        assertEquals(13, state.step(Effect.SavingThrow(0, DifficultyClass(10))).test?.natural)
        val positive = fighter(source, modifiers = listOf(Modifier.Advantage)).tweaked(conditions = poison)
        assertEquals(11, initial(attacker = positive).step(ability).test?.natural)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun `initiative applies scoped modifiers once including a bonus die and surprise cancellation`() {
        val positive = listOf(Modifier.Advantage, Modifier.Flat(3), Modifier.BonusDie(DieSides(4)))
        val actor = fighter(source, modifiers = positive)
        val foe = fighter(target, modifiers = listOf(Modifier.Disadvantage))
        val entries = listOf(InitiativeEntry(source, 1, surprised = true), InitiativeEntry(target, 2))
        faces.addAll(listOf(11, 4, 17, 3))
        val result = TurnOrder.roll(
            entries,
            initial(foe, actor),
            DicePort { die ->
                thrown.add(die.value)
                faces.removeFirst()
            },
        )
        assertEquals(listOf(20, 4, 20, 20), thrown)
        assertEquals(listOf(11, 3), result.entries.map { it.face })
        assertEquals(listOf(19, 5), result.entries.map { it.total })
    }
}

class Dev4GroupInitiativeTest : CombatFixture() {
    @Test
    fun `matching groups share the complete result but an actual bonus change is not lost`() {
        val effects = listOf(Modifier.BonusDie(DieSides(4)), Modifier.Flat(1))
        val same = initial(fighter(target, modifiers = effects), fighter(source, modifiers = effects))
        val entries = listOf(source, target).map { InitiativeEntry(it, 2, group = "shared") }
        val dice = DicePort { faces.removeFirst() }
        faces.addAll(listOf(9, 2))
        assertEquals(listOf(14, 14), TurnOrder.roll(entries, same, dice).entries.map { it.total })
        assertTrue(faces.isEmpty())
        val change = initial(fighter(target, modifiers = effects + Modifier.Flat(1)), fighter(source, modifiers = effects))
        faces.addAll(listOf(9, 2, 9, 2))
        val result = TurnOrder.roll(entries, change, dice)
        assertEquals(listOf(15, 14), result.entries.map { it.total })
        assertEquals(target, result.current)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun `an explicit spell applied after falling survives healing and cannot wake a dying actor`() {
        val fallen = initial().step(damage(30))
        val sleep = fallen.step(Effect.ApplyCondition(Condition.UNCONSCIOUS))
        val restored = sleep.step(Effect.Heal(1)).victim
        assertTrue(Condition.UNCONSCIOUS in restored.conditions)
        val dispelled = sleep.step(Effect.RemoveCondition(Condition.UNCONSCIOUS))
        assertTrue(Condition.UNCONSCIOUS in dispelled.victim.conditions)
        assertFalse(Condition.UNCONSCIOUS in dispelled.step(Effect.Heal(1)).victim.conditions)
    }
}
