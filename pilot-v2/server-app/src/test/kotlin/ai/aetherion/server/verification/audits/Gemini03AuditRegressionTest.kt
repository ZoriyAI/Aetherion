package ai.aetherion.server

import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DifficultyClass
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.TurnId
import ai.aetherion.domain.WeaponStrike
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.CombatState
import ai.aetherion.rules.CombatantFactory
import ai.aetherion.rules.Condition
import ai.aetherion.rules.CreatureState
import ai.aetherion.rules.DamageBasis
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.ReviewedBlueprints
import ai.aetherion.rules.SaveAbility
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.useLegendaryResistance
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class Gemini03AuditRegressionTest : CombatFixture() {
    private fun strike(type: DamageType, amount: Int) = Effect.DealDamage(WeaponStrike(type, null, amount), 0, DamageBasis.DIRECT)

    private fun actor(
        id: ActorId,
        hp: Int,
        maxHp: Int = 200,
        mods: Map<ModifierId, Modifier> = emptyMap(),
        creature: CreatureState? = null,
    ) = CombatantFactory.assemble(
        actor = ActorStateCodec.restore(id, HitPoints(hp), HitPoints(maxHp)),
        ac = ArmorClass(14),
        point = zero,
        movementLeft = 30.0,
        modifiers = mods,
        creature = creature,
    )

    @Test
    fun `GEM3-001 stale failed saving throw cannot use legendary resistance after unrelated action`() {
        val dragonFacts = requireNotNull(catalog.findRecord(BlueprintId("monster:adult-red-dragon"))?.facts?.monster)
        val engine = CombatEngine(catalog, ReviewedBlueprints { null }) { 2 }
        val dragon = actor(target, 150, 256, creature = CreatureState(dragonFacts))
        val base = CombatState(mapOf(source to actor(source, 40, 40), target to dragon))
        val failed = engine.apply(base, Trigger(source, target, turn), Effect.SavingThrow(0, DifficultyClass(18), SaveAbility.WIS))
        assertFalse(failed.test!!.success)
        val resistedNow = failed.useLegendaryResistance(target, failed.version)
        assertTrue(resistedNow.test!!.success)
        assertEquals(2, resistedNow.fighters.getValue(target).creature!!.resistanceLeft)
        val moved = engine.apply(failed, Trigger(source, source, TurnId("t2")), Effect.MoveActor(Point3(5.0, 0.0, 0.0)))
        assertThrows(IllegalArgumentException::class.java) { moved.useLegendaryResistance(target, moved.version) }
    }

    @Test
    fun `GEM3-002 contested check handles Int MAX_VALUE without overflow and double AutoFail cleanly`() {
        val engine = CombatEngine(catalog, ReviewedBlueprints { null }) { 10 }
        val base = CombatState(mapOf(source to actor(source, 20, 20), target to actor(target, 20, 20)))
        val capped = engine.apply(base, Trigger(source, target, turn), Effect.ContestedCheck(5, Int.MAX_VALUE - 10))
        assertFalse(capped.test!!.success)
        assertEquals(15, capped.test!!.total)
        var rolls = 0
        val counting = CombatEngine(catalog, ReviewedBlueprints { null }) {
            rolls += 1
            15
        }
        val auto = mapOf(ModifierId("auto") to Modifier.AutoFail)
        val both = CombatState(mapOf(source to actor(source, 20, 20, auto), target to actor(target, 20, 20, auto)))
        val res = counting.apply(both, Trigger(source, target, turn), Effect.ContestedCheck(10, 0))
        assertEquals(0, rolls)
        assertFalse(res.test!!.success)
        assertTrue(res.test!!.automaticFailure)
        assertNull(res.test!!.total)
    }

    @Test
    fun `GEM3-004 concentration DC boundaries and charmed social scope`() {
        for ((dmg, dc) in listOf(21 to 10, 22 to 11, 59 to 29, 60 to 30, 61 to 30, 80 to 30)) {
            val state = ActorStateCodec.restore(
                target,
                HitPoints(100),
                HitPoints(100),
                activeConcentrations = listOf(SpellId("spell:bless")),
            )
            val caster = CombatantFactory.assemble(state, ArmorClass(14), zero, 30.0)
            assertEquals(dc, initial(caster).step(strike(DamageType.FORCE, dmg)).impact!!.concentrationDc!!.value)
        }
        val engine = CombatEngine(catalog, ReviewedBlueprints { null }) { 10 }
        val p3 = ActorId("p3")
        val base = CombatState(mapOf(source to actor(source, 20, 20), p3 to actor(p3, 20, 20), target to actor(target, 20, 20)))
        val charmed = engine.apply(base, Trigger(source, target, turn), Effect.ApplyCondition(Condition.CHARMED))
        val social = Effect.AbilityCheck(0, DifficultyClass(10), social = true)
        val plain = Effect.AbilityCheck(0, DifficultyClass(10), social = false)
        val charmerSocial = engine.apply(charmed, Trigger(source, target, TurnId("t2")), social)
        val charmerPlain = engine.apply(charmed, Trigger(source, target, TurnId("t3")), plain)
        val otherSocial = engine.apply(charmed, Trigger(p3, target, TurnId("t4")), social)
        assertTrue(charmerSocial.test!!.advantage)
        assertFalse(charmerPlain.test!!.advantage)
        assertFalse(otherSocial.test!!.advantage)
        assertNotEquals(charmerSocial.test!!.advantage, otherSocial.test!!.advantage)
    }
}
