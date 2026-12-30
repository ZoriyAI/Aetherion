package ai.aetherion.rules

import ai.aetherion.domain.AliasResolution
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogDiagnostics
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogIdentity
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.WeaponStrike
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

/** Distinguishes actual additional d6 from a damage total that could accidentally be produced with another die. */
internal class BarbarianFrenzyDiceTest {
    private val f = FrenzyFixture

    @Test
    fun `critical fixed unarmed hit rolls four actual d6 without doubling flat damage`() {
        val critical = f.roll(f.state(), reckless = true, faces = intArrayOf(2, 20))
        val result = f.damage(
            critical,
            faces = intArrayOf(1, 2, 3, 4),
            strike = WeaponStrike(DamageType.BLUDGEONING, null, 1),
        )
        assertEquals(4, result.impact?.firstHitDice)
        assertEquals(16, result.impact?.rolled)
    }

    @Test
    fun `noneligible critical rolls only weapon dice and reports zero rider dice`() {
        val critical = f.roll(f.state(eligible = false), reckless = true, faces = intArrayOf(2, 20))
        val result = f.damage(critical, faces = intArrayOf(4, 5))
        assertEquals(0, result.impact?.firstHitDice)
        assertEquals(14, result.impact?.rolled)
    }
}

/** Validates every supplied damage die and full queue consumption while delegating all effects to [CombatEngine]. */
internal object FrenzyDamageDice {
    fun apply(state: CombatState, trigger: Trigger, damage: Effect.DealDamage, faces: IntArray): CombatState {
        val queue = faces.iterator()
        val dice = DicePort { sides ->
            assertEquals(6, sides.value, "weapon and Frenzy damage must use d6 in this fixture")
            queue.next()
        }
        val engine = CombatEngine(UnusedFrenzyCatalog, ReviewedBlueprints { null }, dice)
        val result = engine.apply(state, trigger, damage)
        assertFalse(queue.hasNext(), "the exact expected damage dice must be consumed")
        return result
    }
}

/** Damage tests must never load a catalog or infer eligibility from named prototypes. */
private object UnusedFrenzyCatalog : CatalogRepository {
    override val identity: CatalogIdentity get() = error("Catalog not used by Frenzy damage tests")
    override fun findRecord(id: BlueprintId): CatalogRecord? = error("Catalog not used by Frenzy damage tests")
    override fun listAccepted(domain: CatalogDomain): List<CatalogRecord> = error("Catalog not used by Frenzy damage tests")
    override fun resolveAlias(key: ai.aetherion.domain.LegacyCatalogKey): AliasResolution = error("Catalog not used by Frenzy damage tests")
    override fun diagnostics(): CatalogDiagnostics = error("Catalog not used by Frenzy damage tests")
}
