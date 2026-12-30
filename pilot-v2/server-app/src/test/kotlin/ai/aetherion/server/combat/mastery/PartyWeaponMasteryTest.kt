package ai.aetherion.server

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.ModifierId
import ai.aetherion.domain.Point3
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.rules.Modifier
import ai.aetherion.rules.Pool
import ai.aetherion.rules.Resource
import ai.aetherion.rules.relocated
import ai.aetherion.rules.withSituationalModifiers
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

internal class PartyWeaponMasteryTest : PartyWeaponMasteryFixture() {
    @Test
    fun trainedKindAndLegalResidentAreRequiredBeforeDiceOrSpend() {
        val untrained = armed("club", false)
        assertTrue("WEAPON:resident:opening" in actions(untrained).legal(frame(untrained)))
        assertFalse("SLOW:resident:opening" in actions(untrained).legal(frame(untrained)))
        val trained = armed("club")
        val action = actions(trained)
        val start = frame(trained)
        assertTrue("SLOW:resident:opening" in action.legal(start))
        listOf("SAP:resident:opening", "SLOW:p2", "SLOW:resident:contact", "SLOW:resident:absent").forEach { key ->
            assertThrows(IllegalArgumentException::class.java) { action.apply(start, key) }
        }
        val far = start.withUnit(firstResident) { it.relocated(point = Point3(10.0, 0.0, 0.0)) }
        assertFalse("SLOW:resident:opening" in action.legal(far))
        assertEquals(1, start.state.fighters.getValue(trained.hero).resources.getValue(Resource(Pool.ACTION)).left)
        assertEquals(emptyList<Int>(), thrown)
    }

    @Test
    fun sapAppliesOnZeroDamageButSlowAndVexDoNot() {
        listOf("mace" to "SAP", "club" to "SLOW", "handaxe" to "VEX").forEach { (kind, order) ->
            val sheet = armed(kind)
            val type = if (kind == "handaxe") DamageType.SLASHING else DamageType.BLUDGEONING
            val start = frame(sheet).withUnit(firstResident) {
                it.withSituationalModifiers(values = mapOf(ModifierId("immunity") to Modifier.Immune(type)))
            }
            faces.addAll(listOf(15, 1))
            val result = actions(sheet).apply(start, "$order:resident:opening")
            assertEquals(true, result.hit)
            assertEquals(0, result.damage)
            assertEquals(if (order == "SAP") 1 else 0, result.state.timedMasteries.effects.size)
        }
    }

    @Test
    fun temporaryHpCountsAsDamageAndSlowImmediatelyReducesMovement() {
        listOf("club" to "SLOW", "handaxe" to "VEX").forEach { (kind, order) ->
            val sheet = armed(kind)
            val start = frame(sheet).withUnit(firstResident) { temporary(it, 10) }
            faces.addAll(listOf(15, 2))
            val result = actions(sheet).apply(start, "$order:resident:opening")
            val target = result.state.fighters.getValue(firstResident)
            assertEquals(profile.maximumHp, target.actor.hp.value)
            assertEquals(8, target.actor.tempHp.value)
            val effect = result.state.timedMasteries.effects.single()
            assertEquals(sheet.hero, effect.source)
            assertEquals(firstResident, effect.target)
            assertEquals(WeaponMastery.valueOf(order), effect.mastery)
            assertEquals(if (order == "SLOW") 20.0 else 30.0, target.movementLeft)
        }
    }

    @Test
    fun missedAndOrdinaryWeaponAttacksNeverGrantTheOptionalRider() {
        val sheet = armed("mace")
        faces.add(1)
        val missed = actions(sheet).apply(frame(sheet), "SAP:resident:opening")
        assertEquals(false, missed.hit)
        assertTrue(missed.state.timedMasteries.effects.isEmpty())
        faces.addAll(listOf(15, 1))
        val ordinary = actions(sheet).apply(frame(sheet), "WEAPON:resident:opening")
        assertEquals(true, ordinary.hit)
        assertTrue(ordinary.state.timedMasteries.effects.isEmpty())
        assertEquals(listOf(20, 20, 6), thrown)
    }
}
