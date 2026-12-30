package ai.aetherion.catalog

import ai.aetherion.domain.AliasResolution
import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogDiagnostics
import ai.aetherion.domain.CatalogDomain
import ai.aetherion.domain.CatalogIdentity
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import ai.aetherion.domain.LegacyCatalogKey
import ai.aetherion.domain.MonsterActionFact
import ai.aetherion.domain.Sha256
import ai.aetherion.domain.StorageFailure
import java.nio.file.Files
import java.nio.file.Path
import java.sql.Connection
import java.sql.DriverManager
import java.sql.ResultSet
import java.util.concurrent.atomic.AtomicLong

class SqliteCatalogAdapter(path: Path, expectedSha256: Sha256) :
    CatalogRepository,
    MonsterReferencePort,
    AutoCloseable {
    private val connection: Connection = openCatalog(path, expectedSha256)
    private val weapons = try {
        readVerifiedWeapons(connection)
    } catch (failure: Exception) {
        connection.close()
        throw StorageFailure.Integrity("Failed to validate weapon snapshot", failure)
    }
    private val translations = lazy { CatalogTranslations(expectedSha256, path.resolveSibling("catalog-text-v1.sqlite")) }
    private val aliasResolutions = AtomicLong()
    override val identity: CatalogIdentity = storageOperation("catalog.identity") {
        CatalogIdentity(expectedSha256, metadata("catalogSnapshotSha256"), metadata("registrySha256"))
    }

    @Synchronized
    override fun referenceText(action: MonsterActionFact): ReviewedActionText? = storageOperation("catalog.action") {
        connection.prepareStatement("SELECT actions_json FROM mech_monsters WHERE entity_id = ?").use { query ->
            query.setString(1, action.monster.raw)
            query.executeQuery().use { rows ->
                if (rows.next()) CatalogJsonFacts.actions(rows.getString(1))?.getOrNull(action.ordinal) else null
            }
        }
    }

    @Synchronized
    override fun findRecord(id: BlueprintId): CatalogRecord? = storageOperation("catalog.find") {
        connection.prepareStatement("SELECT * FROM catalog_entities WHERE entity_id = ?").use { query ->
            query.setString(1, id.raw)
            query.executeQuery().use { rows ->
                if (rows.next()) readCatalogRecord(rows, connection, weapons[id]) else null
            }
        }
    }

    @Synchronized
    override fun listAccepted(domain: CatalogDomain): List<CatalogRecord> = storageOperation("catalog.listAccepted") {
        connection.prepareStatement(
            "SELECT * FROM catalog_entities WHERE domain = ? AND admission = 'accepted' ORDER BY entity_id",
        ).use { query ->
            query.setString(1, domain.name.lowercase())
            query.executeQuery().use { rows ->
                buildList {
                    while (rows.next()) {
                        val id = BlueprintId(rows.getString("entity_id"))
                        add(readCatalogRecord(rows, connection, weapons[id]))
                    }
                }
            }
        }
    }

    /** Labels have no role in admission, selection or mechanical resolution. */
    @Synchronized
    fun displayName(id: BlueprintId, locale: String): String = localizedText(id, locale).name

    /** Point lookup for an already selected id, without building the entire discovery index. */
    @Synchronized
    fun localizedText(id: BlueprintId, locale: String): CatalogText {
        require(locale in translations.value.languages)
        return translations.value.read(id, locale)
    }

    @Synchronized
    fun discovery(graphFile: Path): CatalogSearch = storageOperation("catalog.discovery") {
        CatalogDiscovery(connection, ReviewedRuleGraph(this, graphFile), weapons, translations.value)
    }

    @Synchronized
    override fun resolveAlias(key: LegacyCatalogKey): AliasResolution = storageOperation("catalog.alias") {
        aliasResolutions.incrementAndGet()
        val matches = connection.prepareStatement(
            "SELECT entity_id FROM canonical_key_aliases WHERE legacy_key = ? ORDER BY entity_id",
        ).use { query ->
            query.setString(1, key.raw)
            query.executeQuery().use { rows ->
                buildList { while (rows.next()) add(BlueprintId(rows.getString(1))) }
            }
        }
        when (matches.size) {
            0 -> AliasResolution.NotFound
            1 -> AliasResolution.Unique(matches.single())
            else -> AliasResolution.Ambiguous(matches)
        }
    }

    @Synchronized
    override fun diagnostics(): CatalogDiagnostics = storageOperation("catalog.diagnostics") {
        CatalogDiagnostics(countEntities(), countBooks(), countAliases(), aliasResolutions.get())
    }

    @Synchronized
    override fun close() = storageOperation("catalog.close") {
        try {
            if (translations.isInitialized()) translations.value.close()
        } finally {
            connection.close()
        }
    }

    private fun metadata(key: String): Sha256 = connection.prepareStatement("SELECT value FROM catalog_meta WHERE key = ?").use { query ->
        query.setString(1, key)
        query.executeQuery().use { rows -> metadataValue(rows, key) }
    }

    private fun metadataValue(rows: ResultSet, key: String): Sha256 {
        if (!rows.next()) throw StorageFailure.Integrity("Missing catalog metadata: $key")
        return Sha256(rows.getString(1))
    }

    private fun countEntities(): Long = count("SELECT count(*) FROM catalog_entities")

    private fun countBooks(): Long = count("SELECT count(*) FROM canonical_reference_books")

    private fun countAliases(): Long = count("SELECT count(*) FROM canonical_key_aliases")

    private fun count(sql: String): Long = connection.createStatement().use { statement ->
        statement.executeQuery(sql).use { rows ->
            rows.next()
            rows.getLong(1)
        }
    }
}

internal fun openCatalog(path: Path, expected: Sha256): Connection = storageOperation("catalog.open") {
    val absolute = path.toAbsolutePath().normalize()
    if (!Files.isRegularFile(absolute) || fileHash(absolute) != expected) {
        throw StorageFailure.Integrity("Catalog file SHA-256 mismatch")
    }
    val sidecars = listOf("-wal", "-journal")
    if (sidecars.any { suffix ->
            val sidecar = absolute.resolveSibling("${absolute.fileName}$suffix")
            Files.exists(sidecar) && Files.size(sidecar) > 0
        }
    ) {
        throw StorageFailure.Integrity("Immutable catalog has a pending journal")
    }
    val connection = DriverManager.getConnection("jdbc:sqlite:${absolute.toUri()}?mode=ro&immutable=1")
    try {
        connection.configureSafety()
        connection.createStatement().use { it.execute("PRAGMA query_only = ON") }
        if (fileHash(absolute) != expected) throw StorageFailure.Integrity("Catalog changed while opening")
        connection
    } catch (failure: Exception) {
        connection.close()
        throw failure
    }
}
