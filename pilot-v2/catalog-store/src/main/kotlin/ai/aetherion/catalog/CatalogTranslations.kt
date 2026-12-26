package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.Sha256
import java.nio.file.Path
import java.sql.Connection

/** A text edit can never supply a new mechanical fact. The projection has its own pinned revision. */
internal class CatalogTranslations(base: Sha256, path: Path) : AutoCloseable {
    private val connection = openCatalog(path, projectionHash(base))
    val languages = try {
        readLanguages(connection, base)
    } catch (failure: Exception) {
        connection.close()
        throw failure
    }

    @Synchronized
    fun read(id: BlueprintId, code: String): CatalogText = storageOperation("catalog.translation") {
        connection.prepareStatement(LOOKUP).use { statement ->
            statement.setString(1, id.raw)
            statement.setString(2, code)
            statement.executeQuery().use { row ->
                check(row.next()) { "Missing catalog translation" }
                val result = CatalogText(row.getString(1), row.getString(2))
                check(!row.next()) { "Ambiguous catalog translation" }
                result
            }
        }
    }

    @Synchronized
    override fun close() = connection.close()

    private companion object {
        const val LOOKUP = """
            SELECT t.display_name, t.description FROM prototype p
            JOIN prototype_text t ON t.prototype_id = p.id
            JOIN language l ON l.id = t.language_id
            WHERE p.revision_id = (SELECT id FROM source_revision) AND p.catalog_key = ? AND l.code = ?
        """

        fun projectionHash(base: Sha256): Sha256 {
            val pin = checkNotNull(CatalogTranslations::class.java.getResourceAsStream("/catalog-text-v1.json")).bufferedReader().use {
                CatalogJsonFacts.node(it.readText())
            }
            require(pin.required("base").textValue() == base.raw)
            return Sha256(pin.required("projection").textValue())
        }

        fun readLanguages(connection: Connection, base: Sha256): Map<String, String> {
            connection.createStatement().use { query ->
                query.executeQuery("SELECT file_sha256 FROM source_revision").use {
                    check(it.next() && it.getString(1) == base.raw && !it.next())
                }
            }
            return buildMap {
                connection.eachRow("SELECT code, language_tag FROM language ORDER BY code") {
                    put(it.getString(1), it.getString(2))
                }
                check(isNotEmpty())
            }
        }
    }
}
