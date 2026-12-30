package ai.aetherion.server

import ai.aetherion.domain.DieSides
import ai.aetherion.domain.Point3
import ai.aetherion.rules.CheckAbility
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.HeroArmorTable
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.ShortRest
import ai.aetherion.rules.relocated
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** Exercises the real spell executor and runtime restoration with earned fifth-level sheets. */
internal class FifthLevelSpellTest : CampaignCastingFixtureTest() {
    @Test
    fun damageCantripsAddADieWhileRetainingTheirSingleActionAndNoSlotCost() {
        val cases = listOf(
            Triple(ClassBasis.WIZARD, CampaignSpell.valueOf("FIRE_BOLT"), 10),
            Triple(ClassBasis.DRUID, CampaignSpell.valueOf("POISON_SPRAY"), 12),
            Triple(ClassBasis.CLERIC, CampaignSpell.valueOf("SACRED_FLAME"), 8),
            Triple(ClassBasis.WIZARD, CampaignSpell.valueOf("RAY_OF_FROST"), 8),
            Triple(ClassBasis.SORCERER, CampaignSpell.valueOf("SHOCKING_GRASP"), 8),
        )
        for ((basis, spell, sides) in cases) {
            val sheet = fifthCaster(basis, spell)
            val distance = if (spell == CampaignSpell.valueOf("SHOCKING_GRASP")) 5.0 else 30.0
            val before = thirdFrame(sheet).withUnit(atDistance(distance))
            faces.addAll(listOf(if (spell == CampaignSpell.valueOf("SACRED_FLAME")) 1 else 10, 3, 4))
            val after = casting.perform(spell, sheet, before, target, enemies, engine)
            assertEquals(7, after.damage, spell.name)
            assertEquals(listOf(20, sides, sides), thrown.takeLast(3), spell.name)
            val actor = after.state.fighters.getValue(sheet.hero)
            assertEquals(0, actor.resources.getValue(Resource(Pool.ACTION)).left)
            assertEquals(before.state.fighters.getValue(sheet.hero).actor.slots, actor.actor.slots)
            assertNull(after.pendingBeams)
        }
    }

    @Test
    fun blastPaysOnceAndAwaitsAnIndependentTargetAndAttackBeforeEachBeam() {
        val sheet = fifthCaster(ClassBasis.WARLOCK, CampaignSpell.valueOf("ELDRITCH_BLAST"))
        val before = thirdFrame(sheet).withUnit(atDistance(30.0))
        faces.addAll(listOf(10, 3))
        val first = casting.perform(CampaignSpell.valueOf("ELDRITCH_BLAST"), sheet, before, target, enemies, engine)
        assertEquals(listOf(20, 10), thrown)
        assertEquals(1, first.pendingBeams?.remaining)
        assertEquals(3, first.damage)
        assertTrue(casting.available(CampaignSpell.valueOf("ELDRITCH_BLAST"), sheet, first, target, enemies))
        faces.add(1)
        val second = casting.perform(CampaignSpell.valueOf("ELDRITCH_BLAST"), sheet, first, target, enemies, engine)
        assertEquals(listOf(20, 10, 20), thrown)
        assertFalse(requireNotNull(second.hit))
        assertEquals(0, second.damage)
        assertNull(second.pendingBeams)
        assertFalse(casting.available(CampaignSpell.valueOf("ELDRITCH_BLAST"), sheet, second, target, enemies))
        assertEquals(0, second.state.fighters.getValue(sheet.hero).resources.getValue(Resource(Pool.ACTION)).left)
        assertTrue(second.state.fighters.getValue(sheet.hero).actor.slots.all { it.used.value == 0 })
    }

    @Test
    fun lethalFirstBeamNeverRollsOrRetargetsTheSecondWithoutAChoice() {
        val sheet = fifthCaster(ClassBasis.WARLOCK, CampaignSpell.valueOf("ELDRITCH_BLAST"))
        val before = frame(
            sheet,
            fighter(target, 1).relocated(point = Point3(30.0, 0.0, 0.0)),
            fighter(adjacent).relocated(point = Point3(60.0, 0.0, 0.0)),
        ).withUnit(ActorRuntimeState.fresh(sheet).toCombatant(sheet))
        val opponents = setOf(target, adjacent)
        faces.addAll(listOf(10, 4))
        val first = casting.perform(CampaignSpell.valueOf("ELDRITCH_BLAST"), sheet, before, target, opponents, engine)
        assertEquals(listOf(20, 10), thrown)
        assertNotNull(first.pendingBeams)
        assertFalse(casting.available(CampaignSpell.valueOf("ELDRITCH_BLAST"), sheet, first, target, opponents))
        assertEquals(listOf("ELDRITCH_BLAST:adjacent-enemy", "END_ELDRITCH_BLAST"), casting.beamOrders(sheet, first, opponents))
        faces.addAll(listOf(10, 6))
        val second = casting.perform(CampaignSpell.valueOf("ELDRITCH_BLAST"), sheet, first, adjacent, opponents, engine)
        assertEquals(24, second.state.fighters.getValue(adjacent).actor.hp.value)
        assertNull(second.pendingBeams)
        assertEquals(listOf(20, 10, 20, 10), thrown)
    }

    @Test
    fun pactReactionUsesFourD10AndBothSpentThirdLevelSlotsRecoverOnShortRest() {
        val sheet = fifthCaster(ClassBasis.WARLOCK, CampaignSpell.valueOf("HELLISH_REBUKE"))
        val before = thirdFrame(sheet).let { it.copy(order = it.order.advance()) }
        val offer = requireNotNull(casting.rebuke.offer(sheet, before, target, 4))
        faces.addAll(listOf(1, 2, 3, 4, 5))
        val after = casting.rebuke.resolve(sheet, before.copy(rebuke = offer), engine, true)
        assertEquals(listOf(20, 10, 10, 10, 10), thrown)
        assertEquals(14, after.damage)
        val runtime = ActorRuntimeState.fresh(sheet).update(after.state.fighters.getValue(sheet.hero))
        val spent = runtime.copy(slots = runtime.slots.map { it.copy(used = 2) })
        val rest = ShortRest.complete(
            sheet.hero,
            spent.toCombatant(sheet).actor.hp,
            sheet.maximumHp,
            sheet.scores.constitution,
            spent.availableHitDice.map(::DieSides),
            60,
            emptySet(),
        )
        val recovered = CampaignRestRecovery.shortRest(sheet, spent, rest)
        assertEquals(listOf(RuntimeSlot(3, 0, 2, 2)), recovered.slots)
        assertEquals(recovered, trialJson.readValue(trialJson.writeValueAsString(recovered), ActorRuntimeState::class.java))
    }

    @Test
    fun explicitThirdCircleMissileUsesFiveDartsAndDoesNotTouchLowerSlots() {
        val sheet = fifthCaster(ClassBasis.WIZARD, CampaignSpell.valueOf("MAGIC_MISSILE"))
        val before = thirdFrame(sheet)
        val key = "MAGIC_MISSILE:3:second,second,second,second,second"
        assertTrue(key in casting.missiles.orders(sheet, before, enemies))
        assertFalse(casting.available(CampaignSpell.valueOf("MAGIC_MISSILE"), sheet, before, target, enemies, 4))
        faces.addAll(listOf(1, 2, 3, 4, 1))
        val after = casting.missiles.perform(sheet, before, enemies, key, engine)
        assertEquals(listOf(4, 4, 4, 4, 4), thrown)
        assertEquals(16, after.damage)
        assertEquals(listOf(0, 0, 1), after.state.fighters.getValue(sheet.hero).actor.slots.map { it.used.value })
    }
}

/** Builds every receipt against the same original choices, preserving the real character-sheet validation path. */
internal fun CampaignCastingFixtureTest.fifthCaster(
    basis: ClassBasis,
    spell: CampaignSpell,
    preparedCure: Boolean = false,
): CharacterSheet {
    val noDice = DicePort { error("Fixed HP does not roll") }
    val input = characterInput(basis).copy(armor = null, shield = false, intelligence = 14, wisdom = 18, charisma = 16)
    fun build(gain: LevelGain) = input.build(
        TrialHero("p1", "Fifth level caster", basis, "Any setting"),
        HeroArmorTable.load(catalog),
        preparedCureWounds = preparedCure,
        spells = setOf(spell),
        gain = gain,
    )
    val third = thirdMagicGain(basis)
    val fourth = third.copy(fourth = FourthLevelGain.award(build(third), listOf(CheckAbility.STR, CheckAbility.STR), false, noDice))
    return build(fourth.copy(fifth = FifthLevelGain.award(build(fourth), false, noDice)))
}
