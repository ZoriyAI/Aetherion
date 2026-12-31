package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.Cover
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.Counter
import ai.aetherion.rules.CreatureState
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Effect
import ai.aetherion.rules.FireDefense
import ai.aetherion.rules.InitiativeRoll
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.TurnOrder
import ai.aetherion.rules.relocated
import ai.aetherion.rules.useLegendaryResistance
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class FireBreathTest : CombatFixture() {
    private val action = Resource(Pool.ACTION)
    private val order = TurnOrder(listOf(InitiativeRoll(source, 10, 14)))
    private val axis = Point3(1.0, 0.0, 0.0)
    private val rules = engine.fireBreath
    private val defense = FireDefense(target, Cover.NONE, 0)
    private val second = ActorId("ally")
    private val first = fighter(target).relocated(point = Point3(15.0, 0.0, 0.0))
    private fun dragon(age: String) = CreatureState(
        requireNotNull(catalog.findRecord(BlueprintId("monster:" + age + "-red-dragon"))?.facts?.monster),
    )
    private val attacker = fighter(source).tweaked(creature = dragon("young"), resources = mapOf(action to Counter(1, 1)))
    private val ready = order.startTurn(initial(first, attacker), 40.0)

    @Test
    fun explicitOriginInclusionNeedsTheCompleteTargetSetBeforeAnyRoll() {
        val targets = listOf(defense, FireDefense(source, Cover.NONE, 0))
        assertThrows(IllegalArgumentException::class.java) { rules.begin(ready, order, turn, axis, targets) }
        assertThrows(IllegalArgumentException::class.java) {
            rules.begin(ready, order, turn, axis, listOf(defense), includeOrigin = true)
        }
        val diceCount = requireNotNull(attacker.creature?.facts?.traits?.fireCone).dice.value
        assertTrue(thrown.isEmpty())
        faces.addAll(List(diceCount) { 1 })
        val started = rules.begin(ready, order, turn, axis, targets, includeOrigin = true)
        assertEquals(targets, started.remaining)
        assertEquals(diceCount, started.sharedDamage)
        assertTrue(faces.isEmpty())
    }

    @Test
    fun sharedRollSeparateSavesAndCover() {
        val ally = fighter(second, modifiers = listOf(Modifier.Resistance(DamageType.FIRE))).relocated(point = Point3(30.0, 15.0, 0.0))
        val state = ready.copy(fighters = ready.fighters + (second to ally))
        val other = FireDefense(second, Cover.HALF, 1)
        assertThrows(IllegalArgumentException::class.java) { rules.begin(state, order, turn, axis, listOf(defense)) }
        faces.addAll(List(15) { 1 } + listOf(4, 14, 14))
        val started = rules.begin(state, order, turn, axis, listOf(defense, other))
        val once = rules.resolve(rules.save(started), false)
        assertEquals(19, once.state.impact?.taken)
        val done = rules.resolve(rules.save(once), false)
        assertTrue(done.completed)
        assertEquals(4, done.state.impact?.taken)
        assertEquals(List(16) { 6 } + listOf(20, 20), thrown)
        assertEquals(0, done.state.fighters.getValue(source).resources.getValue(action).left)
        assertThrows(IllegalArgumentException::class.java) { rules.save(done) }
    }

    @Test
    fun blockedAndOutsideActorsDoNotRollAndRechargeIsBoundToTurnStart() {
        val ally = first.tweaked(actor = fighter(second).actor, point = Point3(30.0, 16.0, 0.0))
        val state = ready.copy(fighters = ready.fighters + (second to ally))
        val spent = rules.begin(state, order, turn, axis, listOf(defense.copy(cover = Cover.TOTAL))).state
        assertTrue(thrown.isEmpty())
        val next = order.advance()
        val failed = next.startTurn(spent, 40.0, DicePort { 4 })
        assertThrows(IllegalArgumentException::class.java) { next.startTurn(failed, 40.0, DicePort { 6 }) }
        assertThrows(IllegalArgumentException::class.java) { rules.begin(failed, next, turn, axis, listOf(defense)) }
        val fresh = next.advance().startTurn(failed, 40.0, DicePort { 5 })
        assertFalse(fresh.fighters.getValue(source).creature!!.breathSpent)
        assertFalse(spent.fighters.getValue(source).creature!!.afterCompletedRest().breathSpent)
    }

    @Test
    fun concentrationStopsProgressWithoutRerollingDamage() {
        faces.addAll(List(16) { 1 } + listOf(1, 12))
        val focus = ready.step(Effect.StartConcentration(SpellId("focus")))
        val run = rules.begin(focus, order, turn, axis, listOf(defense))
        val pending = rules.resolve(rules.save(run), false)
        assertFalse(pending.completed)
        assertThrows(IllegalArgumentException::class.java) { rules.save(pending) }
        assertTrue(rules.concentration(pending, target, pending.state.version, 0).completed)
        assertEquals(18, thrown.size)
    }

    @Test
    fun legendaryResistanceIsAChoiceAndSuccessStillTakesHalf() {
        val monster = dragon("adult")
        assertEquals(3, monster.resistanceLeft)
        assertEquals(4, monster.copy(inLair = true).resistanceLeft)
        val roll = Effect.SavingThrow(0, DifficultyClass(14))
        val hit = Effect.DealDamage(WeaponStrike(DamageType.COLD, null, 11), result = DamageBasis.SAVE_FOR_HALF)
        faces.addAll(listOf(2, 14, 1))
        val state = initial(first.tweaked(creature = monster.copy(resistanceSpent = 2)))
        val failed = state.step(roll)
        assertEquals(11, failed.step(hit).impact?.taken)
        assertEquals(1, failed.victim.creature!!.resistanceLeft)
        val success = failed.useLegendaryResistance(target, failed.version)
        assertEquals(0, success.victim.creature!!.resistanceLeft)
        assertEquals(1, success.victim.resources.getValue(reaction).left)
        assertEquals(5, success.step(hit).impact?.taken)
        assertThrows(IllegalArgumentException::class.java) { success.useLegendaryResistance(target, success.version) }
        val passed = state.step(roll)
        assertThrows(IllegalArgumentException::class.java) { passed.useLegendaryResistance(target, passed.version) }
        val exhausted = success.step(hit).step(roll)
        assertThrows(IllegalArgumentException::class.java) { exhausted.useLegendaryResistance(target, exhausted.version) }
    }

    @Test
    fun twoCastersInOneConeResolveTheirOwnSavesAndFocusInOrder() {
        val ally = fighter(second).relocated(point = Point3(30.0, 10.0, 0.0))
        val both = ready.copy(fighters = ready.fighters + (second to ally))
            .step(Effect.StartConcentration(SpellId("first-focus")), self)
            .step(Effect.StartConcentration(SpellId("other-focus")), Trigger(second, second, turn))
        val defenses = listOf(defense, FireDefense(second, Cover.NONE, 0))
        faces.addAll(List(16) { 1 } + listOf(2, 3, 20, 11))
        val started = rules.begin(both, order, turn, axis, defenses)
        val firstHit = rules.resolve(rules.save(started), false)
        assertThrows(IllegalArgumentException::class.java) { rules.save(firstHit) }
        val firstDone = rules.concentration(firstHit, target, firstHit.state.version, 0)
        assertTrue(firstDone.state.victim.actor.activeConcentrations.isEmpty())
        assertEquals(14, firstDone.state.victim.actor.hp.value)
        val secondHit = rules.resolve(rules.save(firstDone), false)
        assertFalse(secondHit.completed)
        val done = rules.concentration(secondHit, second, secondHit.state.version, 0)
        assertTrue(done.completed)
        val survivor = done.state.fighters.getValue(second).actor
        assertEquals(listOf(SpellId("other-focus")), survivor.activeConcentrations)
        assertEquals(22, survivor.hp.value)
        assertEquals(List(16) { 6 } + List(4) { 20 }, thrown)
    }
}
