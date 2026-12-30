package ai.aetherion.server

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.SlotCount
import ai.aetherion.domain.SpellCircle
import ai.aetherion.domain.SpellId
import ai.aetherion.domain.SpellSlots
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.withSituationalModifiers
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class CampaignMagicMissileTest : CampaignCastingFixtureTest() {
    @Test
    fun dartsHitTogetherBeforeConcentrationAndUseSeparateDamageRolls() {
        val sheet = caster(ClassBasis.WIZARD, CampaignSpell.valueOf("MAGIC_MISSILE"))
        val victim = atDistance(
            120.0,
        ).withSituationalModifiers(values = mapOf(ModifierId("force") to Modifier.Resistance(DamageType.FORCE)))
        val concentrated = victim.tweaked(actor = victim.actor.withMagic(activeConcentrations = listOf(SpellId("spell:bless"))))
        val before = frame(sheet, concentrated)
        val key = "MAGIC_MISSILE:1:${target.raw},${target.raw},${target.raw}"
        assertTrue(key in casting.missiles.orders(sheet, before, enemies))
        faces.addAll(listOf(1, 2, 4, 20, 20, 20))
        val after = casting.missiles.perform(sheet, before, enemies, key, engine)
        assertEquals(listOf(2, 3, 5), after.missileHits.map { it.rolled })
        assertEquals(listOf(1, 1, 2), after.missileHits.map { it.taken })
        assertEquals(26, after.state.fighters.getValue(target).actor.hp.value)
        assertEquals(target, after.state.awaitingConcentration?.target)
        assertEquals(0, after.state.fighters.getValue(sheet.hero).resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(1, after.state.fighters.getValue(sheet.hero).actor.slots.single().used.value)
        assertEquals(setOf(sheet.hero), after.state.slotCasters)
        val movement = PartyBattleMovement(emptyMap(), CampaignBattleProfile(catalog), engine)
        var resolved = after
        repeat(3) { resolved = movement.concentration(resolved) }
        assertNull(resolved.state.awaitingConcentration)
        assertTrue(resolved.missileSaves.isEmpty())
        assertEquals(listOf(4, 4, 4, 20, 20, 20), thrown)
    }

    @Test
    fun failedConcentrationSkipsRemainingSavesForThatCreature() {
        val sheet = caster(ClassBasis.SORCERER, CampaignSpell.valueOf("MAGIC_MISSILE"))
        val victim = fighter(target)
        val before = frame(sheet, victim.tweaked(actor = victim.actor.withMagic(activeConcentrations = listOf(SpellId("spell:bless")))))
        faces.addAll(listOf(1, 1, 1, 1))
        val hit = casting.missiles.perform(sheet, before, enemies, "MAGIC_MISSILE:1:second,second,second", engine)
        val movement = PartyBattleMovement(emptyMap(), CampaignBattleProfile(catalog), engine)
        val resolved = movement.concentration(hit)
        assertNull(resolved.state.awaitingConcentration)
        assertTrue(resolved.state.fighters.getValue(target).actor.activeConcentrations.isEmpty())
        assertEquals(listOf(4, 4, 4, 20), thrown)
    }

    @Test
    fun legalAllocationsIncludeAlliesAndSelfAndRespectSightRangeAndSlots() {
        val sheet = caster(ClassBasis.WIZARD, CampaignSpell.valueOf("MAGIC_MISSILE"))
        val before = frame(sheet, atDistance(120.0), fighter(adjacent))
        val orders = casting.missiles.orders(sheet, before, enemies + adjacent)
        assertEquals(10, orders.size)
        assertTrue("MAGIC_MISSILE:1:p1,p1,p1" in orders)
        val far = before.withUnit(atDistance(120.1))
        assertFalse(casting.missiles.orders(sheet, far, enemies).any { it.contains(target.raw) })
        val caster = before.state.fighters.getValue(sheet.hero)
        val spent = before.withUnit(
            caster.tweaked(
                actor = caster.actor.withMagic(
                    slots = listOf(
                        SpellSlots(SpellCircle(1), SlotCount(1), SlotCount(1)),
                    ),
                ),
            ),
        )
        assertTrue(casting.missiles.orders(sheet, spent, enemies).isEmpty())
        val unseen = before.copy(state = before.state.copy(lines = before.state.lines - (sheet.hero to target)))
        assertFalse(casting.missiles.orders(sheet, unseen, enemies).any { it.contains(target.raw) })
    }

    @Test
    fun higherSlotCreatesOneAdditionalDartPerLevel() {
        val sheet = caster(ClassBasis.WIZARD, CampaignSpell.valueOf("MAGIC_MISSILE"))
        val before = frame(sheet)
        val caster = before.state.fighters.getValue(sheet.hero)
        val slots = listOf(SpellSlots(SpellCircle(2), SlotCount(0), SlotCount(1)))
        val ready = before.withUnit(caster.tweaked(actor = caster.actor.withMagic(slots = slots)))
        val key = "MAGIC_MISSILE:2:second,second,second,second"
        assertTrue(key in casting.missiles.orders(sheet, ready, enemies))
        faces.addAll(listOf(1, 2, 3, 4))
        val hit = casting.missiles.perform(sheet, ready, enemies, key, engine)
        assertEquals(14, hit.damage)
        assertEquals(1, hit.state.fighters.getValue(sheet.hero).actor.slots.single().used.value)
    }
}
