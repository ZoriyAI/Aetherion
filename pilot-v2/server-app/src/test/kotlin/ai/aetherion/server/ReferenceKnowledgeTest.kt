package ai.aetherion.server

import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogDomain
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test
import java.nio.file.Files
import java.nio.file.Path

internal class ReferenceKnowledgeTest {
    private val root = Path.of(System.getProperty("aetherion.root"))
    private val file = root.resolve("data/catalog-v2.sqlite")
    private val config = root.resolve("examples/reference-local.json").toString()
    private val view = mapOf(
        "phase" to CampaignPhase.PLAY,
        "sheet" to emptyMap<String, String>(),
        "equippedWeapon" to mapOf("id" to "weapon:dagger"),
        "selectedSpells" to listOf("spell:healing-word", "spell:healing-word"),
        "preparedCureWounds" to true,
        "spellOptions" to listOf("spell:fire-bolt"),
        "weaponOptions" to listOf(mapOf("id" to "weapon:club")),
    )

    @Test
    fun optionalLookupIsAfterProjectionAndNeverScansOptions() {
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val rendered = referenceView(view, catalog, config)
            val cards = trialJson.readTree(trialJson.writeValueAsBytes(rendered)).required("referenceCards")
            assertEquals(listOf("weapon:dagger", "spell:healing-word", "spell:cure-wounds"), cards.map { it["id"].textValue() })
            assertEquals("Кинжал", cards[0]["ru"]["name"].textValue())
            assertEquals("Dagger", cards[0]["en"]["name"].textValue())
            assertEquals("ADVISORY", cards[0]["usage"].textValue())
            assertEquals(view, requireNotNull(rendered) - "referenceCards")
            assertFalse(view.containsKey("referenceCards"))
        }
    }

    @Test
    fun offInvalidMissingOrHiddenLeavesExactlyTheOriginalView() {
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            assertNull(referenceView(null, catalog, config))
            assertSame(view, referenceView(view, catalog, null))
            assertSame(view, referenceView(view, catalog, "not-a-config"))
            val empty = view - "sheet"
            assertSame(empty, referenceView(empty, catalog, config))
            for (phase in listOf(CampaignPhase.HANDOFF, CampaignPhase.REJECTED, CampaignPhase.DRAFT)) {
                val hidden = view + ("phase" to phase)
                assertSame(hidden, referenceView(hidden, catalog, config))
            }
        }
    }

    @Test
    fun noArbitraryTargetReferenceDomainOrUnselectedSpell() {
        SqliteCatalogAdapter(file, expectedCatalogHash()).use { catalog ->
            val provider = LocalSqliteReferenceProvider(catalog)
            assertNull(provider.card(BlueprintId("monster:skeleton"), CatalogDomain.MONSTER))
            assertNull(provider.card(BlueprintId("weapon:dagger"), CatalogDomain.SPELL))
            assertNull(provider.card(BlueprintId("weapon:missing"), CatalogDomain.WEAPON))
            val forged = view + mapOf(
                "selectedSpells" to listOf("spell:bless", "monster:commoner"),
                "preparedCureWounds" to false,
                "equippedWeapon" to mapOf("id" to "spell:cure-wounds"),
            )
            assertSame(forged, referenceView(forged, catalog, config))
        }
    }

    @Test
    fun brokenTranslationNeverChangesTheResultOrFallsBackToAnotherLanguage() {
        val directory = Files.createTempDirectory("aetherion-translation-fault-")
        val local = Files.copy(file, directory.resolve(file.fileName))
        Files.writeString(directory.resolve("catalog-text-v1.sqlite"), "corrupt projection")
        SqliteCatalogAdapter(local, expectedCatalogHash()).use { catalog ->
            assertSame(view, referenceView(view, catalog, config))
        }
    }
}
