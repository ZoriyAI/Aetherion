package ai.aetherion.catalog

import ai.aetherion.domain.AliasResolution
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.DamageType
import ai.aetherion.domain.LegacyCatalogKey
import ai.aetherion.domain.Sha256
import ai.aetherion.domain.WeaponMastery
import ai.aetherion.domain.WeaponProperty
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.nio.file.Path

internal val referenceCatalogHash = Sha256("7325046f06cb797655716793460fb08fe53c43bbf0cd1653b68c96fc6c96bfd8")

internal fun referenceCatalogPath(): Path = Path.of(System.getProperty("aetherion.root"), "data/catalog-v2.sqlite")

abstract class CatalogPortContractTest {
    protected abstract fun <T> withCatalog(action: (CatalogRepository) -> T): T

    @Test
    fun `legacy lookup has no fuzzy substitution and counts each resolution`() = withCatalog { catalog ->
        val before = catalog.diagnostics().aliasResolutions
        assertEquals(AliasResolution.NotFound, catalog.resolveAlias(LegacyCatalogKey("rule:light")))
        assertEquals(
            AliasResolution.Unique(BlueprintId("armor:breastplate")),
            catalog.resolveAlias(LegacyCatalogKey("armor:breastplate")),
        )
        val goblins = catalog.resolveAlias(LegacyCatalogKey("monster:goblin")) as AliasResolution.Ambiguous
        assertEquals(3, goblins.candidates.size)
        assertEquals(before + 3, catalog.diagnostics().aliasResolutions)
        assertTrue(goblins.candidates.all { catalog.findRecord(it) != null })
    }

    @Test
    fun `canonical records are typed snapshots with structured facts`() = withCatalog { catalog ->
        val record = catalog.findRecord(BlueprintId("armor:breastplate"))
        assertNotNull(record)
        assertEquals(CatalogDomain.ARMOR, record?.domain)
        assertNotNull(record?.facts?.equipment?.baseAc)
        assertEquals(record, catalog.findRecord(BlueprintId("armor:breastplate")))
        assertEquals(null, catalog.findRecord(BlueprintId("unknown:not-present")))
    }
}

class SqliteCatalogContractTest : CatalogPortContractTest() {
    @Test
    fun `every alias resolves to precisely the complete source candidate set`() = withRealCatalog { source, catalog ->
        assertEquals(85L, catalog.diagnostics().aliasCount)
        assertEquals(85, source.aliases.values.sumOf { it.size })
        assertEquals(83, source.aliases.size)
        val before = catalog.diagnostics().aliasResolutions
        for ((key, expected) in source.aliases) {
            val actual = when (val result = catalog.resolveAlias(LegacyCatalogKey(key))) {
                AliasResolution.NotFound -> emptyList()
                is AliasResolution.Unique -> listOf(result.id)
                is AliasResolution.Ambiguous -> result.candidates
            }
            assertEquals(expected, actual, key)
            assertTrue(actual.all { catalog.findRecord(it)?.id == it }, key)
        }
        assertEquals(before + 83, catalog.diagnostics().aliasResolutions)
    }

    @Test
    fun `all 38 weapons retain every independently reviewed field`() = withRealCatalog { source, catalog ->
        val reviewed = readWeaponTestSource()
        val records = source.projected(catalog).filterValues { it.domain == CatalogDomain.WEAPON }
        assertEquals(38, records.size)
        assertEquals(38, reviewed.size)
        assertEquals(reviewed.keys, records.keys)
        records.forEach { (id, record) ->
            val row = reviewed.getValue(id)
            assertEquals(row.required("content_sha256").textValue(), source.entities.getValue(id).text("source_hash"))
            val facts = requireNotNull(record.facts.equipment?.weapon)
            assertReviewedWeapon(row, facts)
            val damage = source.damageTypes.getValue(id).text("concept_id").removePrefix("dmg:")
            assertEquals(damage, facts.damageType.name.lowercase(), id.raw)
        }
    }

    @Test
    fun `flail mace and morningstar preserve empty properties and all facts`() = withCatalog { catalog ->
        val expected = mapOf(
            "weapon:flail" to (8 to DamageType.BLUDGEONING),
            "weapon:mace" to (6 to DamageType.BLUDGEONING),
            "weapon:morningstar" to (8 to DamageType.PIERCING),
        )
        expected.forEach { (id, damage) ->
            val facts = requireNotNull(catalog.findRecord(BlueprintId(id))?.facts?.equipment?.weapon)
            assertEquals(emptySet<WeaponProperty>(), facts.properties, id)
            assertEquals(1, facts.handsRequired.value, id)
            assertEquals(damage.second, facts.damageType, id)
            assertEquals(1, facts.diceCount?.value, id)
            assertEquals(damage.first, facts.diceSides?.value, id)
            assertNull(facts.fixedDamage, id)
            assertEquals(WeaponMastery.SAP, facts.mastery, id)
            assertFalse(facts.ranged, id)
            assertNull(facts.normalRange, id)
            assertNull(facts.longRange, id)
            assertNull(facts.versatileDamage, id)
        }
    }

    override fun <T> withCatalog(action: (CatalogRepository) -> T): T =
        SqliteCatalogAdapter(referenceCatalogPath(), referenceCatalogHash).use(action)
}

class FakeCatalogContractTest : CatalogPortContractTest() {
    override fun <T> withCatalog(action: (CatalogRepository) -> T): T = action(FakeCatalog())
}
