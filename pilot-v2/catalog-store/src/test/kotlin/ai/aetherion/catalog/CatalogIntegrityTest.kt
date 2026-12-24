package ai.aetherion.catalog

import ai.aetherion.domain.AliasResolution
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.LegacyCatalogKey
import ai.aetherion.domain.Sha256
import ai.aetherion.domain.StorageFailure
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import java.nio.file.Files

class CatalogIntegrityTest {
    @Test
    fun `real catalog counts and pinned bytes survive reads without sidecars`() {
        val path = referenceCatalogPath()
        val before = fileHash(path)
        assertEquals(referenceCatalogHash, before)
        SqliteCatalogAdapter(path, referenceCatalogHash).use { catalog ->
            val diagnostics = catalog.diagnostics()
            assertEquals(2282L, diagnostics.entityCount)
            assertEquals(110L, diagnostics.bookCount)
            assertEquals(85L, diagnostics.aliasCount)
            assertEquals(
                Sha256("172ae28d43bece52e3e5f25c325ec0348af64ccef2086094751da170af674ac6"),
                catalog.identity.snapshotSha256,
            )
            val first = catalog.findRecord(BlueprintId("armor:breastplate"))
            repeat(3) { catalog.resolveAlias(LegacyCatalogKey("monster:goblin")) }
            assertEquals(first, catalog.findRecord(BlueprintId("armor:breastplate")))
        }
        assertEquals(before, fileHash(path))
        assertFalse(Files.exists(path.resolveSibling("${path.fileName}-wal")))
    }

    @Test
    fun `wrong or changed file hash is rejected before catalog access`() {
        assertThrows(StorageFailure.Integrity::class.java) {
            SqliteCatalogAdapter(referenceCatalogPath(), Sha256("0".repeat(64)))
        }
        val copy = Files.createTempDirectory("aetherion-catalog-tamper-").resolve("changed.sqlite")
        Files.copy(referenceCatalogPath(), copy)
        Files.newOutputStream(copy, java.nio.file.StandardOpenOption.APPEND).use { it.write(0) }
        assertThrows(StorageFailure.Integrity::class.java) { SqliteCatalogAdapter(copy, referenceCatalogHash) }
    }

    @Test
    fun `ambiguous candidate snapshots cannot be mutated through a collection cast`() {
        val source = mutableListOf(BlueprintId("first"), BlueprintId("second"))
        val snapshot = AliasResolution.Ambiguous(source)
        source.clear()
        assertEquals(2, snapshot.candidates.size)
        assertThrows(ClassCastException::class.java) {
            (snapshot.candidates as MutableList<BlueprintId>).clear()
        }
    }
}
