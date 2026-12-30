package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.Cover
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Counter
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.Effect
import ai.aetherion.rules.InitiativeEntry
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.ReviewedBlueprints
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.TurnOrder
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class AuditDev4RegressionTest : CombatFixture() {
    private fun unit(
        id: String,
        hp: Int,
        point: Point3 = zero,
        conditions: Set<Condition> = emptySet(),
        modifiers: Map<ModifierId, Modifier> = emptyMap(),
    ) = CombatantFactory.assemble(
        actor = ActorStateCodec.restore(ActorId(id), HitPoints(hp), HitPoints(30)),
        ac = ArmorClass(12),
        point = point,
        movementLeft = 30.0,
        conditions = conditions,
        resources = mapOf(Resource(Pool.REACTION) to Counter(1, 1)),
        modifiers = modifiers,
    )

    @Test
    fun `DEV4-BUG-01 zero HP applies Unconscious and heal or nat-20 clears it`() {
        val attacker = ActorId("goblin")
        val hero = ActorId("hero")
        val initial = CombatState(mapOf(attacker to unit("goblin", 15, Point3(5.0, 0.0, 0.0)), hero to unit("hero", 5)))
        val rolls = ArrayDeque(listOf(12, 20))
        val engine = CombatEngine(catalog, ReviewedBlueprints { null }) { rolls.removeFirst() }
        val strike = WeaponStrike(DamageType.SLASHING, null, 5)
        val dropped = engine.apply(initial, Trigger(attacker, hero, TurnId("t1")), Effect.DealDamage(strike, 0, DamageBasis.DIRECT))
        assertTrue(Condition.UNCONSCIOUS in dropped.fighters.getValue(hero).conditions)
        val melee = engine.apply(dropped, Trigger(attacker, hero, TurnId("t2")), Effect.AttackRoll(5, SightLine(Cover.NONE, false)))
        assertTrue(melee.test!!.critical)
        val healed = engine.apply(dropped, Trigger(hero, hero, TurnId("t3")), Effect.Heal(4))
        assertFalse(Condition.UNCONSCIOUS in healed.fighters.getValue(hero).conditions)
        val nat20 = CombatEngine(catalog, ReviewedBlueprints { null }) { 20 }
        val revived = nat20.apply(dropped, Trigger(hero, hero, TurnId("t4")), Effect.DeathSave(0))
        assertEquals(1, revived.fighters.getValue(hero).actor.hp.value)
        assertFalse(Condition.UNCONSCIOUS in revived.fighters.getValue(hero).conditions)
    }

    @Test
    fun `DEV4-BUG-02 prone crawl costs 2x normal and 3x difficult across six worlds`() {
        val worlds = listOf("high-fantasy", "hard-scifi", "detective", "dieselpunk", "biopunk", "aether-chronicle")
        for (world in worlds) {
            val hero = ActorId("$world-hero")
            val state = CombatState(mapOf(hero to unit(hero.raw, 20, conditions = setOf(Condition.PRONE))))
            val engine = CombatEngine(catalog, ReviewedBlueprints { null }) { 10 }
            val normal = engine.apply(state, Trigger(hero, hero, TurnId("$world-n")), Effect.MoveActor(Point3(10.0, 0.0, 0.0)))
            assertEquals(10.0, normal.fighters.getValue(hero).movementLeft, 1e-6)
            val diff = engine.apply(state, Trigger(hero, hero, TurnId("$world-d")), Effect.MoveActor(Point3(5.0, 0.0, 0.0), true))
            assertEquals(15.0, diff.fighters.getValue(hero).movementLeft, 1e-6)
            assertThrows(IllegalArgumentException::class.java) {
                engine.apply(state, Trigger(hero, hero, TurnId("$world-x")), Effect.MoveActor(Point3(11.0, 0.0, 0.0), true))
            }
        }
    }

    @Test
    fun `DEV4-BUG-03 poisoned ability check has disadvantage and TurnOrder honors modifiers`() {
        val hero = ActorId("hero")
        val foe = ActorId("foe")
        val poisoned = unit("hero", 20, conditions = setOf(Condition.POISONED))
        val checkRolls = ArrayDeque(listOf(18, 4))
        val engine = CombatEngine(catalog, ReviewedBlueprints { null }) { checkRolls.removeFirst() }
        val checked = engine.apply(
            CombatState(mapOf(hero to poisoned, foe to unit("foe", 15))),
            Trigger(hero, hero, TurnId("t1")),
            Effect.AbilityCheck(2, DifficultyClass(15)),
        )
        assertEquals(4, checked.test!!.natural)
        val mods = mapOf(
            ModifierId("m1") to Modifier.Advantage,
            ModifierId("m2") to Modifier.Flat(3),
            ModifierId("m3") to Modifier.BonusDie(DieSides(4)),
        )
        val initRolls = ArrayDeque(listOf(5, 16, 4, 10))
        val order = TurnOrder.roll(
            listOf(InitiativeEntry(hero, 2), InitiativeEntry(foe, 1)),
            CombatState(mapOf(hero to unit("hero", 20, modifiers = mods), foe to unit("foe", 15))),
            DicePort { initRolls.removeFirst() },
        )
        assertEquals(25, order.entries.first { it.actor == hero }.total)
        assertTrue(initRolls.isEmpty())
    }
}
