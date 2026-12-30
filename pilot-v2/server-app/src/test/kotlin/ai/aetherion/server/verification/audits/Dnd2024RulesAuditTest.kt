package ai.aetherion.server

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.ActorStateCodec
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.DieSides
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
import ai.aetherion.rules.DeathTrack
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.ReviewedBlueprints
import ai.aetherion.rules.ShortRest
import ai.aetherion.rules.Trigger
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class Dnd2024RulesAuditTest : CombatFixture() {
    private fun strike(type: DamageType, amount: Int) = Effect.DealDamage(WeaponStrike(type, null, amount), 0, DamageBasis.DIRECT)

    private fun actor(
        id: ActorId,
        hp: Int,
        maxHp: Int = 40,
        mods: Map<ModifierId, Modifier> = emptyMap(),
        death: DeathTrack = DeathTrack(),
        creature: CreatureState? = null,
    ) = CombatantFactory.assemble(
        actor = ActorStateCodec.restore(id, HitPoints(hp), HitPoints(maxHp)),
        ac = ArmorClass(14),
        point = zero,
        movementLeft = 30.0,
        death = death,
        modifiers = mods,
        creature = creature,
    )

    @Test
    fun `GEM2-001 skeleton takes double bludgeoning damage per SRD 5_2_1 p325`() {
        val skeletonFacts = requireNotNull(catalog.findRecord(BlueprintId("monster:skeleton"))?.facts?.monster)
        val skeleton = actor(target, 13, 13, creature = CreatureState(skeletonFacts))
        val state = initial(skeleton)
        val after = state.step(strike(DamageType.BLUDGEONING, 5))
        assertEquals(10, after.impact!!.taken)
        assertEquals(3, after.victim.actor.hp.value)
        assertEquals(0, state.step(strike(DamageType.POISON, 5)).impact!!.taken)
    }

    @Test
    fun `GEM2-002 autoFail consumes no dice sets automaticFailure and gives one death failure`() {
        val cursed = actor(target, 0, mods = mapOf(ModifierId("curse") to Modifier.AutoFail))
        var rolled = 0
        val engine = CombatEngine(catalog, ReviewedBlueprints { null }) {
            rolled += 1
            1
        }
        val state = CombatState(mapOf(source to fighter(source), target to cursed))
        val after = engine.apply(state, Trigger(target, target, TurnId("t-auto")), Effect.DeathSave(0))
        val result = requireNotNull(after.test)
        assertEquals(0, rolled)
        assertTrue(result.automaticFailure)
        assertNull(result.natural)
        assertNull(result.total)
        assertFalse(result.success)
        assertEquals(1, after.fighters.getValue(target).death.failures)
    }

    @Test
    fun `GEM2-003 grantTempHp rejects dead creature while allowing living zero hp creature`() {
        val dead = actor(target, 0, death = DeathTrack(dead = true))
        assertThrows(IllegalArgumentException::class.java) {
            initial(dead).step(Effect.GrantTempHp(8, replace = true))
        }
        val dying = actor(target, 0, death = DeathTrack(stable = true))
        val shielded = initial(dying).step(Effect.GrantTempHp(8, replace = true))
        assertEquals(8, shielded.victim.actor.tempHp.value)
    }

    @Test
    fun `CALC-001 damage order reduction then resistance then vulnerability beats wrong alternatives`() {
        val mods = mapOf(
            ModifierId("r") to Modifier.Reduction(5),
            ModifierId("res") to Modifier.Resistance(DamageType.FIRE),
            ModifierId("vul") to Modifier.Vulnerability(DamageType.FIRE),
        )
        val after = initial(actor(target, 40, 40, mods = mods)).step(strike(DamageType.FIRE, 28))
        val actual = after.impact!!.taken
        val wrongVulnFirst = ((28 - 5) * 2) / 2
        val wrongRedAfterRes = ((28 / 2) - 5) * 2
        assertEquals(22, actual)
        assertNotEquals(wrongVulnFirst, actual)
        assertNotEquals(wrongRedAfterRes, actual)
    }

    @Test
    fun `CALC-002 concentration dc boundaries short rest min 1 and stunned movement 2024`() {
        val concentrating = initial(actor(target, 120, 120)).step(Effect.StartConcentration(SpellId("spell:bless")), self)
        assertEquals(10, concentrating.step(strike(DamageType.SLASHING, 21)).impact!!.concentrationDc!!.value)
        assertEquals(11, concentrating.step(strike(DamageType.SLASHING, 22)).impact!!.concentrationDc!!.value)
        assertEquals(30, concentrating.step(strike(DamageType.SLASHING, 80)).impact!!.concentrationDc!!.value)
        val rest = ShortRest.complete(target, HitPoints(5), HitPoints(20), AbilityScore(4), listOf(DieSides(6)), 60, emptySet())
        assertEquals(1, rest.spend(target, DieSides(6)) { 1 }.spend.recovered.value)
        val stunned = initial().step(Effect.ApplyCondition(Condition.STUNNED))
        assertEquals(Point3(5.0, 0.0, 0.0), stunned.step(Effect.MoveActor(Point3(5.0, 0.0, 0.0))).victim.point)
    }

    @Test
    fun `CALC-003 three system interaction catalog skeleton vulnerability immunity temp hp and concentration`() {
        val mods = mapOf(ModifierId("ward") to Modifier.Reduction(3))
        val base = initial(actor(target, 40, 40, mods = mods))
            .step(Effect.TransformEntity(BlueprintId("monster:skeleton")))
            .step(Effect.StartConcentration(SpellId("spell:hex")), self)
            .step(Effect.ApplyCondition(Condition.EXHAUSTION))
            .step(Effect.GrantTempHp(4, replace = true))
        assertEquals(0, base.victim.exhaustionLevel)
        val hit = base.step(strike(DamageType.BLUDGEONING, 15))
        assertEquals(24, hit.impact!!.taken)
        assertEquals(4, hit.impact!!.absorbed)
        assertEquals(20, hit.victim.actor.hp.value)
        assertEquals(12, hit.impact!!.concentrationDc!!.value)
        faces.add(11)
        val saved = engine.concentrationSave(hit, target, hit.version, bonus = 0)
        assertFalse(saved.test!!.success)
        assertEquals(11, saved.test!!.total)
        assertTrue(saved.fighters.getValue(target).actor.activeConcentrations.isEmpty())
    }
}
