package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.DamageDice
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DiceCount
import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Feet
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellAreaSpec
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.Counter
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Placement
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.ReviewedBlueprints
import ai.aetherion.rules.Trigger
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class AuditDev3RegressionTest : CombatFixture() {
    private fun combatant(id: String, hp: Int, ac: Int = 12, mods: Map<ModifierId, Modifier> = emptyMap()) = CombatantFactory.assemble(
        actor = ActorStateCodec.restore(ActorId(id), HitPoints(hp), HitPoints(40)),
        ac = ArmorClass(ac),
        point = zero,
        movementLeft = 30.0,
        resources = mapOf(Resource(Pool.REACTION) to Counter(1, 1)),
        modifiers = mods,
    )

    @Test
    fun `DEV3-BUG-02 reaction targeting provoker hits provoker not responder`() {
        val provoker = ActorId("goblin")
        val responder = ActorId("hero")
        val state = CombatState(mapOf(provoker to combatant("goblin", 15, 10), responder to combatant("hero", 20, 15)))
        val rolls = ArrayDeque(listOf(6))
        val engine = CombatEngine(catalog, ReviewedBlueprints { null }) { rolls.removeFirst() }
        val strike = WeaponStrike(DamageType.SLASHING, DamageDice(DiceCount(1), DieSides(8)), null)
        val opened = engine.apply(
            state,
            Trigger(provoker, responder, TurnId("t1")),
            Effect.OpenReactionWindow(Effect.DealDamage(strike, 2, DamageBasis.DIRECT), againstProvoker = true),
        )
        val after = engine.respond(opened, responder, opened.window!!.nonce, accept = true)
        assertEquals(20, after.fighters.getValue(responder).actor.hp.value)
        assertEquals(7, after.fighters.getValue(provoker).actor.hp.value)
    }

    @Test
    fun `DEV3-BUG-03 AutoFail modifier overrides natural 20 on DeathSave`() {
        val hero = ActorId("hero")
        val downed = combatant("hero", 0, mods = mapOf(ModifierId("curse") to Modifier.AutoFail))
        val state = CombatState(mapOf(hero to downed))
        val engine = CombatEngine(catalog, ReviewedBlueprints { null }) { 20 }
        val after = engine.apply(state, Trigger(hero, hero, TurnId("t2")), Effect.DeathSave(0))
        assertFalse(after.test!!.success)
        assertEquals(0, after.fighters.getValue(hero).actor.hp.value)
        assertEquals(1, after.fighters.getValue(hero).death.failures)
    }

    @Test
    fun `DEV3-BUG-04 Emanation RollingSphere and Line origin boundary evaluate cleanly`() {
        val emanation = Placement(SpellAreaSpec.Emanation(Feet(15)), listOf(zero))
        assertTrue(emanation.contains(Point3(10.0, 0.0, 0.0)) { _, _ -> true })
        assertFalse(emanation.contains(Point3(20.0, 0.0, 0.0)) { _, _ -> true })

        val rolling = Placement(SpellAreaSpec.RollingSphere(Feet(5), Feet(30), Feet(5)), listOf(zero))
        assertTrue(rolling.contains(Point3(2.5, 0.0, 0.0)) { _, _ -> true })
        assertFalse(rolling.contains(Point3(3.0, 0.0, 0.0)) { _, _ -> true })

        // SRD 5.2.1 p. 184 gives the creator the option to include the line's origin.
        val spec = SpellAreaSpec.Line(Feet(100), Feet(5))
        val axis = Point3(1.0, 0.0, 0.0)
        val line = Placement(spec, listOf(zero), axis)
        assertFalse(line.contains(zero) { _, _ -> true })
        val inclusive = Placement(spec, listOf(zero), axis, includeOrigin = true)
        assertTrue(inclusive.contains(zero) { _, _ -> true })
        assertFalse(inclusive.contains(zero) { _, _ -> false })
    }

    @Test
    fun `DND2024 damage order 28 minus 5 resistance vulnerability yields 22 across six worlds`() {
        val worlds = listOf("high-fantasy", "low-magic", "detective", "dieselpunk", "hard-scifi", "biopunk")
        for (world in worlds) {
            val attacker = ActorId("$world-attacker")
            val defender = ActorId("$world-defender")
            val mods = mapOf(
                ModifierId("m1") to Modifier.Reduction(5),
                ModifierId("m2") to Modifier.Resistance(DamageType.FIRE),
                ModifierId("m3") to Modifier.Vulnerability(DamageType.FIRE),
            )
            val state = CombatState(mapOf(attacker to combatant(attacker.raw, 30), defender to combatant(defender.raw, 30, mods = mods)))
            val engine = CombatEngine(catalog, ReviewedBlueprints { null }) { 1 }
            val strike = WeaponStrike(DamageType.FIRE, null, 28)
            val after = engine.apply(
                state,
                Trigger(attacker, defender, TurnId("$world-t1")),
                Effect.DealDamage(strike, 0, DamageBasis.DIRECT),
            )
            assertEquals(22, after.impact!!.taken, "World $world must preserve D&D 2024 damage order")
            assertEquals(8, after.fighters.getValue(defender).actor.hp.value)
        }
    }
}
