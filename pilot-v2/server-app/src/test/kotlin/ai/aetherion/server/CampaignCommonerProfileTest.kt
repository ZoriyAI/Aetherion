package ai.aetherion.server

import ai.aetherion.domain.AbilityScore
import ai.aetherion.domain.ArmorClass
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogAdmission
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.Feet
import ai.aetherion.domain.HitPoints
import ai.aetherion.domain.Point3
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

internal class CampaignCommonerProfileTest : CombatFixture() {
    private val row get() = requireNotNull(catalog.findRecord(CampaignCommonerBaselinePolicy.KEY))
    private val facts get() = requireNotNull(row.facts.monster)

    @Test
    fun exactCurrentDatabaseBaselineOwnsRuntimeNumbersAndKeepsReferenceStatus() {
        val source = CampaignCommonerBaselinePolicy.read(row)
        assertEquals("49b4cf6291cad27c638493e56fbc6fd209cc67c2a0060a8482b8301a88495f18", CampaignCommonerBaselinePolicy.fingerprint(source))
        assertEquals(
            "{\"hitPoints\":4,\"armorClass\":10,\"walk\":30,\"strength\":10,\"dexterity\":10,\"intelligence\":10,\"challengeRating\":0.0}",
            trialJson.writeValueAsString(source),
        )
        val profile = CampaignBattleProfile(catalog)
        val unit = profile.unit(Point3(0.0, 0.0, 0.0))
        val sheet = characterInput(ClassBasis.FIGHTER).build(hero(ClassBasis.FIGHTER))
        assertEquals(facts.hitPoints, unit.actor.hp)
        assertEquals(facts.hitPoints, unit.actor.maxHp)
        assertEquals(facts.armorClass, unit.ac)
        assertEquals(facts.walk?.value, profile.npcSpeed)
        assertEquals(requireNotNull(facts.abilities).intelligence.value, profile.npcIntelligence)
        assertEquals(Math.floorDiv(source.strength - 10, 2), profile.strength(sheet, profile.npc))
        assertEquals(Math.floorDiv(source.dexterity - 10, 2), profile.dexterity(sheet, profile.npc))
        assertEquals(2, profile.attackBonus(sheet, profile.npc))
        assertEquals(1, profile.strike(sheet, profile.npc).fixed)
        assertNull(profile.strike(sheet, profile.npc).dice)
        assertNull(unit.creature)
        assertNull(unit.form)
        assertEquals(CatalogAdmission.REFERENCE, row.admission)
    }

    @Test
    fun changingAnyAdmittedDatabaseFactRequiresNewSourceReview() {
        val scores = requireNotNull(facts.abilities)
        val changes = listOf(
            facts.copy(hitPoints = HitPoints(facts.hitPoints.value + 1)),
            facts.copy(armorClass = ArmorClass(facts.armorClass.value + 1)),
            facts.copy(walk = Feet(requireNotNull(facts.walk).value + 5)),
            facts.copy(abilities = scores.copy(strength = AbilityScore(scores.strength.value + 1))),
            facts.copy(abilities = scores.copy(dexterity = AbilityScore(scores.dexterity.value + 1))),
            facts.copy(challengeRating = 0.125),
        )
        changes.forEach { changed ->
            assertThrows(IllegalArgumentException::class.java) {
                CampaignCommonerBaselinePolicy.read(row.copy(facts = row.facts.copy(monster = changed)))
            }
        }
    }

    @Test
    fun changingOnlyIntelligenceRequiresNewSourceReview() {
        val scores = requireNotNull(facts.abilities)
        val changed = facts.copy(abilities = scores.copy(intelligence = AbilityScore(scores.intelligence.value + 1)))
        val failure = assertThrows(IllegalArgumentException::class.java) {
            CampaignCommonerBaselinePolicy.read(row.copy(facts = row.facts.copy(monster = changed)))
        }
        assertEquals("Commoner baseline requires source review", failure.message)
    }

    @Test
    fun missingFieldsWrongIdentityDomainAndEveryOtherStatusAreRejected() {
        val cases = listOf(
            null,
            row.copy(id = BlueprintId("monster:other-commoner")),
            row.copy(domain = CatalogDomain.RULE_TAXONOMY),
            row.copy(admission = CatalogAdmission.ACCEPTED),
            row.copy(admission = CatalogAdmission.REJECTED),
            row.copy(facts = row.facts.copy(monster = null)),
            row.copy(facts = row.facts.copy(monster = facts.copy(walk = null))),
            row.copy(facts = row.facts.copy(monster = facts.copy(abilities = null))),
        )
        cases.forEach { candidate ->
            assertThrows(IllegalArgumentException::class.java) { CampaignCommonerBaselinePolicy.read(candidate) }
        }
    }
}
