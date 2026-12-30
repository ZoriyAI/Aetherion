package ai.aetherion.server

import ai.aetherion.domain.ArmorClass
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** Numeric expectations are independent of the production formula and the catalog's admission policy. */
internal class CastingArithmeticTest : CampaignCastingFixtureTest() {
    @Test
    fun admittedClassesSelectTheirOwnCastingAbilityAndAddTrainingOnlyToAttackAndDc() {
        val cases = listOf(
            Triple(ClassBasis.WIZARD, CampaignSpell.valueOf("FIRE_BOLT"), listOf(2, 4, 12)),
            Triple(ClassBasis.CLERIC, CampaignSpell.valueOf("SACRED_FLAME"), listOf(4, 6, 14)),
            Triple(ClassBasis.DRUID, CampaignSpell.valueOf("POISON_SPRAY"), listOf(4, 6, 14)),
            Triple(ClassBasis.BARD, CampaignSpell.valueOf("HEALING_WORD"), listOf(3, 5, 13)),
            Triple(ClassBasis.SORCERER, CampaignSpell.valueOf("FIRE_BOLT"), listOf(3, 5, 13)),
            Triple(ClassBasis.WARLOCK, CampaignSpell.valueOf("ELDRITCH_BLAST"), listOf(3, 5, 13)),
        )
        val admitted = ClassBasis.entries.filter { it.targetedTradition() != null }
        assertEquals(cases.map { it.first }.toSet(), admitted.toSet())
        for ((basis, spell, expected) in cases) {
            val roll = caster(basis, spell).castingRoll()
            assertEquals(expected[0], roll.modifier, basis.name)
            assertEquals(expected[1], roll.trainedBonus, basis.name)
            assertEquals(expected[2], roll.saveDc.value, basis.name)
        }
    }

    @Test
    fun rangedSpellsAcrossAllThreeAbilitiesHitExactlyAtArmorClass() {
        for ((basis, spell, armor) in listOf(
            Triple(ClassBasis.WIZARD, CampaignSpell.valueOf("FIRE_BOLT"), 14),
            Triple(ClassBasis.SORCERER, CampaignSpell.valueOf("FIRE_BOLT"), 15),
            Triple(ClassBasis.DRUID, CampaignSpell.valueOf("POISON_SPRAY"), 16),
        )) {
            val sheet = caster(basis, spell)
            val exact = atDistance(30.0).tweaked(ac = ArmorClass(armor))
            faces.addAll(listOf(10, 1))
            val hit = casting.perform(spell, sheet, frame(sheet, exact), target, enemies, engine)
            assertEquals(true, hit.hit, basis.name)
            assertEquals(1, hit.damage, basis.name)
            faces.add(10)
            val miss = casting.perform(
                spell,
                sheet,
                frame(sheet, exact.tweaked(ac = ArmorClass(armor + 1))),
                target,
                enemies,
                engine,
            )
            assertEquals(false, miss.hit, basis.name)
            assertEquals(0, miss.damage, basis.name)
        }
        assertEquals(listOf(20, 10, 20, 20, 10, 20, 20, 12, 20), thrown)
    }

    @Test
    fun wisdomHealingAddsFourWithoutProficiencyOrMaximumHpClamping() {
        for (basis in listOf(ClassBasis.CLERIC, ClassBasis.DRUID)) {
            val sheet = caster(basis, CampaignSpell.valueOf("HEALING_WORD"))
            faces.addAll(listOf(2, 3))
            val result = casting.perform(
                CampaignSpell.valueOf("HEALING_WORD"),
                sheet,
                frame(sheet, fighter(target, 10)),
                target,
                enemies,
                engine,
            )
            assertEquals(9, result.healed, basis.name)
            assertEquals(19, result.state.fighters.getValue(target).actor.hp.value, basis.name)
        }
        assertEquals(listOf(4, 4, 4, 4), thrown)
    }
}
