package ai.aetherion.arch

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/** ADR-0143. A casting definition is data. Order names may still occur at existing wire boundaries. */
class SpellCompositionTest {
    @Test
    fun noInlineSpellRecipesInCombatOrCasting() {
        val sources = ArchitecturePolicy.sources("server-app").filter { (path, _) ->
            val name = path.joinToString("/")
            "/combat/" in name || "/character/casting/" in name
        }
        assertTrue(sources.any { it.first.fileName.toString() == "CampaignSpells.kt" })
        val offenders = sources.filter { (_, source) -> embedsRecipe(source) }.map { it.first.fileName }
        assertTrue(offenders.isEmpty(), offenders.toString())
    }

    @Test
    fun rejectsConcreteIdentityAndDiceButAllowsComposedRows() {
        assertTrue(embedsRecipe("""val id = "spell:example-test""""))
        assertTrue(embedsRecipe("enum class CampaignSpell { SAMPLE }"))
        assertTrue(embedsRecipe("SpellDamage(DamageType.FIRE, DieSides(8))"))
        assertFalse(embedsRecipe("SpellDamage(requireNotNull(damage), DieSides(sides), bonus)"))
    }

    private fun embedsRecipe(source: String) = listOf(
        Regex(""""spell:[a-z0-9-]+""""),
        Regex("""enum\s+class\s+CampaignSpell\b"""),
        Regex("""SpellDamage\s*\(\s*DamageType\."""),
    ).any { it.containsMatchIn(source) }
}
