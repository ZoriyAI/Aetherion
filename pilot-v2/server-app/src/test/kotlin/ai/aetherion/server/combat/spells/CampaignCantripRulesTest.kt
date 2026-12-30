package ai.aetherion.server

import ai.aetherion.domain.Cover
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.ModifierId
import ai.aetherion.rules.Condition
import ai.aetherion.rules.Effect
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.SightLine
import ai.aetherion.rules.Trigger
import ai.aetherion.rules.withSituationalModifiers
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignCantripRulesTest : CampaignCastingFixtureTest() {
    private val flame = CampaignSpell.valueOf("SACRED_FLAME")
    private val blast = CampaignSpell.valueOf("ELDRITCH_BLAST")
    private val poison = CampaignSpell.valueOf("POISON_SPRAY")
    private val cleric by lazy { caster(ClassBasis.CLERIC, flame) }

    private fun flameAt(before: CampaignBattleFrame, vararg results: Int): CampaignBattleFrame {
        faces.addAll(results.toList())
        return casting.perform(flame, cleric, before, target, enemies, engine)
    }

    private fun line(path: SightLine) = frame(cleric, atDistance(60.0)).let {
        it.copy(state = it.state.copy(lines = mapOf((cleric.hero to target) to path)))
    }

    @Test
    fun savingThrowDoesNotAddCoverOrRollAnAttackAndSuccessCannotCarryOverThePriorImpact() {
        for (cover in listOf(Cover.HALF, Cover.THREE_QUARTERS)) {
            val first = flameAt(line(SightLine(cover, false)), 13, 7)
            assertEquals(14, first.spellSave?.targetNumber)
            assertEquals(false, first.spellSave?.success)
            assertEquals(7, first.damage)
            val next = flameAt(first.withPool(cleric, Pool.ACTION, 1), 14)
            assertNull(next.hit)
            assertNull(next.state.impact)
            assertEquals(0, next.damage)
            assertEquals(23, next.state.fighters.getValue(target).actor.hp.value)
            assertEquals(true, next.spellSave?.success)
            assertEquals(0, next.state.fighters.getValue(cleric.hero).resources.getValue(Resource(Pool.ACTION)).left)
        }
        assertEquals(listOf(20, 8, 20, 20, 8, 20), thrown)
    }

    @Test
    fun noActionOrRollForTotalCoverObscurementInvisibleBlindnessOrCharmByTarget() {
        val normal = frame(cleric, atDistance(10.0))
        val hero = normal.state.fighters.getValue(cleric.hero)
        val charmed = engine.apply(normal.state, Trigger(target, cleric.hero, turn), Effect.ApplyCondition(Condition.CHARMED))
        val invisible = normal.withUnit(atDistance(10.0).tweaked(conditions = setOf(Condition.INVISIBLE)))
        val invalid = listOf(
            line(SightLine(Cover.TOTAL, false)),
            line(SightLine(Cover.NONE, true)),
            invisible,
            normal.withUnit(hero.tweaked(conditions = setOf(Condition.BLINDED))),
            normal.copy(state = charmed),
        )
        invalid.forEach { before ->
            assertFalse(casting.available(flame, cleric, before, target, enemies))
            assertThrows(IllegalArgumentException::class.java) { flameAt(before) }
        }
        val path = clear.copy(attackerDetectsInvisible = true)
        val seen = invisible.copy(state = invisible.state.copy(lines = mapOf((cleric.hero to target) to path)))
        assertTrue(casting.available(flame, cleric, seen, target, enemies))
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun helplessTargetsFailDexWithoutD20ButNeverTakeAnAttackCritical() {
        listOf(Condition.STUNNED, Condition.PARALYZED, Condition.UNCONSCIOUS, Condition.PETRIFIED).forEach { condition ->
            val result = flameAt(frame(cleric, atDistance(5.0).tweaked(conditions = setOf(condition))), 7)
            assertEquals(true, result.spellSave?.automaticFailure)
            assertNull(result.spellSave?.natural)
            assertEquals(if (condition == Condition.PETRIFIED) 3 else 7, result.damage)
        }
        val incapacitated = flameAt(frame(cleric, atDistance(5.0).tweaked(conditions = setOf(Condition.INCAPACITATED))), 15)
        assertEquals(true, incapacitated.spellSave?.success)
        assertEquals(listOf(8, 8, 8, 8, 20), thrown)
    }

    @Test
    fun restrainedTargetRollsWithDisadvantageAndRadiantResistanceHalvesOnlyTheActualDamage() {
        val unit = atDistance(10.0).tweaked(
            conditions = setOf(Condition.RESTRAINED),
            modifiers = mapOf(ModifierId("ward") to Modifier.Resistance(DamageType.RADIANT)),
        )
        val result = flameAt(frame(cleric, unit), 18, 1, 7)
        assertEquals(1, result.spellSave?.natural)
        assertEquals(3, result.damage)
        assertEquals(listOf(20, 20, 8), thrown)
    }

    @Test
    fun exactRangeAndFreeHandApplyBeforeEverySomaticCantrip() {
        val club = HeldWeapon("p1", "item:" + "c".repeat(32), "weapon:club", "STR")
        for ((spell, basis, feet) in listOf(
            Triple(blast, ClassBasis.WARLOCK, 120.0),
            Triple(poison, ClassBasis.DRUID, 30.0),
            Triple(flame, ClassBasis.CLERIC, 60.0),
        )) {
            val sheet = caster(basis, spell)
            val occupied = caster(basis, spell, club, shield = true)
            val exact = frame(sheet, atDistance(feet))
            assertTrue(casting.available(spell, sheet, exact, target, enemies))
            assertFalse(casting.available(spell, sheet, frame(sheet, atDistance(feet + 0.1)), target, enemies))
            assertFalse(casting.available(spell, occupied, frame(occupied), target, enemies))
            assertFalse(casting.available(spell, sheet, exact, sheet.hero, enemies))
            assertFalse(casting.available(spell, sheet, exact, target, enemies + adjacent))
        }
        assertTrue(thrown.isEmpty())
    }

    @Test
    fun warlockCharismaAndDruidWisdomAreDistinctAndPoisonNeverInflictsPoisoned() {
        val warlock = caster(ClassBasis.WARLOCK, blast)
        val druid = caster(ClassBasis.DRUID, poison)
        faces.addAll(listOf(9, 9, 12))
        val miss = casting.perform(blast, warlock, frame(warlock, atDistance(15.0)), target, enemies, engine)
        assertEquals(false, miss.hit)
        val hit = casting.perform(poison, druid, frame(druid, atDistance(15.0)), target, enemies, engine)
        assertEquals(12, hit.damage)
        assertFalse(Condition.POISONED in hit.state.fighters.getValue(target).conditions)
        assertEquals(listOf(20, 20, 12), thrown)
    }

    @Test
    fun attackCriticalUsesTwoDamageDiceAndCorrectDamageImmunities() {
        for ((spell, type) in listOf(blast to DamageType.FORCE, poison to DamageType.POISON)) {
            val sheet = caster(ClassBasis.WARLOCK, spell)
            val warded = atDistance(20.0).withSituationalModifiers(values = mapOf(ModifierId("ward") to Modifier.Immune(type)))
            faces.addAll(listOf(20, 5, 6))
            val result = casting.perform(spell, sheet, frame(sheet, warded), target, enemies, engine)
            assertEquals(true, result.hit)
            assertEquals(0, result.damage)
            assertNull(result.spellSave)
        }
        assertEquals(listOf(20, 10, 10, 20, 12, 12), thrown)
    }
}
