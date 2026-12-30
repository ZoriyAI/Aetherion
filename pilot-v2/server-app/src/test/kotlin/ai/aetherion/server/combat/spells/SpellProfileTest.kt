package ai.aetherion.server

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.SpellCircle
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class SpellProfileTest {
    @Test
    fun attacksInheritTheAttackProcedureButNeverEachOthersDiceOrElement() {
        val expected = mapOf(
            CampaignSpell.valueOf("FIRE_BOLT") to (DamageType.FIRE to 10),
            CampaignSpell.valueOf("ELDRITCH_BLAST") to (DamageType.FORCE to 10),
            CampaignSpell.valueOf("POISON_SPRAY") to (DamageType.POISON to 12),
            CampaignSpell.valueOf("RAY_OF_FROST") to (DamageType.COLD to 8),
            CampaignSpell.valueOf("SHOCKING_GRASP") to (DamageType.LIGHTNING to 8),
        )
        for ((spell, profile) in expected) {
            assertEquals(0, spell.cost.circle)
            assertEquals(Pool.ACTION, spell.cost.pool)
            val strike = (spell.resolution as SpellAttack).damage.strike()
            assertEquals(profile.first, strike.type)
            val dice = requireNotNull(strike.dice)
            assertEquals(profile.second, dice.sides.value)
            assertEquals(1, dice.count.value)
        }
        assertEquals(expected.keys, CampaignSpell.entries.filter { it.resolution is SpellAttack }.toSet())
    }

    @Test
    fun historicalOrderNamesRoundTripToTheSameCatalogProfile() {
        val orders = listOf(
            "HEALING_WORD", "FIRE_BOLT", "ELDRITCH_BLAST", "POISON_SPRAY", "SACRED_FLAME",
            "MAGIC_MISSILE", "HELLISH_REBUKE", "RAY_OF_FROST", "SHOCKING_GRASP",
        )
        for (order in orders) {
            val profile = CampaignSpell.valueOf(order)
            val json = trialJson.writeValueAsString(profile)
            assertEquals("\"$order\"", json)
            assertSame(profile, trialJson.readValue(json, CampaignSpell::class.java))
        }
    }

    @Test
    fun risingSlotAddsADartOrADamageDieWithoutChangingTheKindOfPayment() {
        val circles = listOf(1, 2, 9).map(::SpellCircle)
        val volley = CampaignSpell.valueOf("MAGIC_MISSILE").resolution as DartVolley
        val reaction = CampaignSpell.valueOf("HELLISH_REBUKE").resolution as DamageReaction
        assertEquals(listOf(3, 4, 11), circles.map(volley::count))
        assertEquals(listOf(2, 3, 10), circles.map { requireNotNull(reaction.strike(it).dice).count.value })
        assertEquals(Pool.REACTION, CampaignSpell.valueOf("HELLISH_REBUKE").cost.pool)
        assertEquals(Pool.ACTION, CampaignSpell.valueOf("MAGIC_MISSILE").cost.pool)
        assertEquals(Pool.BONUS_ACTION, CampaignSpell.valueOf("HEALING_WORD").cost.pool)
        assertThrows(IllegalArgumentException::class.java) { volley.count(SpellCircle(0)) }
    }
}
