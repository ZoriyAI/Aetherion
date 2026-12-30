package ai.aetherion.server

import ai.aetherion.domain.DamageType
import ai.aetherion.domain.SpellCircle
import ai.aetherion.rules.Pool
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class SpellProfileTest {
    @Test
    fun attacksInheritTheAttackProcedureButNeverEachOthersDiceOrElement() {
        val expected = mapOf(
            CampaignSpell.FIRE_BOLT to (DamageType.FIRE to 10),
            CampaignSpell.ELDRITCH_BLAST to (DamageType.FORCE to 10),
            CampaignSpell.POISON_SPRAY to (DamageType.POISON to 12),
            CampaignSpell.RAY_OF_FROST to (DamageType.COLD to 8),
            CampaignSpell.SHOCKING_GRASP to (DamageType.LIGHTNING to 8),
        )
        for ((spell, profile) in expected) {
            assertEquals(CastingCost.CANTRIP, spell.cost)
            val strike = (spell.resolution as SpellAttack).damage.strike()
            assertEquals(profile.first, strike.type)
            val dice = requireNotNull(strike.dice)
            assertEquals(profile.second, dice.sides.value)
            assertEquals(1, dice.count.value)
        }
        assertEquals(expected.keys, CampaignSpell.entries.filter { it.resolution is SpellAttack }.toSet())
    }

    @Test
    fun risingSlotAddsADartOrADamageDieWithoutChangingTheKindOfPayment() {
        val circles = listOf(1, 2, 9).map(::SpellCircle)
        assertEquals(DartVolley, CampaignSpell.MAGIC_MISSILE.resolution)
        assertEquals(DamageReaction, CampaignSpell.HELLISH_REBUKE.resolution)
        assertEquals(listOf(3, 4, 11), circles.map(DartVolley::count))
        assertEquals(listOf(2, 3, 10), circles.map { requireNotNull(DamageReaction.strike(it).dice).count.value })
        assertEquals(Pool.REACTION, CampaignSpell.HELLISH_REBUKE.cost.pool)
        assertEquals(Pool.ACTION, CampaignSpell.MAGIC_MISSILE.cost.pool)
        assertEquals(Pool.BONUS_ACTION, CampaignSpell.HEALING_WORD.cost.pool)
        assertThrows(IllegalArgumentException::class.java) { DartVolley.count(SpellCircle(0)) }
    }
}
