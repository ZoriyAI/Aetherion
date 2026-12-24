package ai.aetherion.catalog

import ai.aetherion.domain.BlueprintId
import ai.aetherion.domain.CatalogRecord
import ai.aetherion.domain.CatalogRepository
import java.sql.Connection
import java.sql.DriverManager
import java.sql.ResultSet

internal class RealCatalogSource(connection: Connection) {
    val aliases = sourceRows(connection, "SELECT legacy_key, entity_id FROM canonical_key_aliases ORDER BY legacy_key, entity_id")
        .groupBy({ it.text("legacy_key") }, { BlueprintId(it.text("entity_id")) })
    val ids = sourceRows(connection, "SELECT entity_id FROM catalog_entities ORDER BY entity_id")
        .map { BlueprintId(it.text("entity_id")) }
    val entities = sourceRows(connection, "SELECT * FROM catalog_entities").byEntityId()
    val equipment = sourceRows(connection, "SELECT * FROM mech_equipment").byEntityId()
    val monsters = sourceRows(connection, "SELECT * FROM mech_monsters").byEntityId()
    val spells = sourceRows(connection, "SELECT * FROM mech_spells").byEntityId()
    val damageTypes = sourceRows(connection, "SELECT * FROM entity_facets WHERE axis = 'damage_type'")
        .byEntityId()

    fun projected(catalog: CatalogRepository): Map<BlueprintId, CatalogRecord> = ids.associateWith { id ->
        requireNotNull(catalog.findRecord(id)) { "Missing real catalog record: ${id.raw}" }
    }
}

internal typealias SourceCatalogRow = Map<String, Any?>

internal fun SourceCatalogRow.text(column: String): String = requireNotNull(this[column] as String?) {
    "Missing required source string: $column"
}

internal fun SourceCatalogRow.intOrNull(column: String): Int? = (this[column] as Number?)?.toInt()

internal fun SourceCatalogRow.longOrNull(column: String): Long? = (this[column] as Number?)?.toLong()

internal fun SourceCatalogRow.doubleOrNull(column: String): Double? = (this[column] as Number?)?.toDouble()

internal fun <T> withRealCatalog(action: (RealCatalogSource, CatalogRepository) -> T): T =
    DriverManager.getConnection("jdbc:sqlite:${referenceCatalogPath().toUri()}?mode=ro&immutable=1").use { connection ->
        val source = RealCatalogSource(connection)
        SqliteCatalogAdapter(referenceCatalogPath(), referenceCatalogHash).use { catalog -> action(source, catalog) }
    }

private fun List<SourceCatalogRow>.byEntityId(): Map<BlueprintId, SourceCatalogRow> =
    associateBy { BlueprintId(it.text("entity_id")) }.also { require(it.size == size) }

private fun sourceRows(connection: Connection, sql: String): List<SourceCatalogRow> =
    connection.createStatement().use { statement -> statement.executeQuery(sql).use(::collectRows) }

private fun collectRows(rows: ResultSet): List<SourceCatalogRow> = buildList {
    while (rows.next()) {
        add(readSourceRow(rows))
    }
}

private fun readSourceRow(rows: ResultSet): SourceCatalogRow {
    val metadata = rows.metaData
    return (1..metadata.columnCount).associate { metadata.getColumnName(it) to rows.getObject(it) }
}
