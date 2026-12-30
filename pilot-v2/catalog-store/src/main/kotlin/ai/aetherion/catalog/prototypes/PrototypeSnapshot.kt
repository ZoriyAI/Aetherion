package ai.aetherion.catalog

import com.fasterxml.jackson.databind.JsonNode
import org.sqlite.SQLiteConnection
import java.security.MessageDigest
import java.sql.Connection
import java.sql.DriverManager
import java.util.Collections

/**
 * Deserializes already pinned bytes into SQLite memory. It never opens a disk path or extracts a database resource.
 * Hash, schema version, integrity, all foreign keys, every table count and provenance are checked before exposure.
 */
internal object PrototypeSnapshot {
    fun read(bytes: ByteArray, pin: JsonNode): List<SpellPrototypeRow> = open(bytes, pin).use { connection ->
        checkCatalog(connection, pin)
        Collections.unmodifiableList(
            PrototypeSpellReader(connection).read().also { spells ->
                require(spells.size == pin.required("counts").required("spell").intValue())
                require(spells.all { it.version == pin.required("libraryVersion").intValue() })
            },
        )
    }

    internal fun open(bytes: ByteArray, pin: JsonNode): SQLiteConnection {
        require(bytes.isNotEmpty() && bytes.size <= 1_048_576)
        require(pin.required("schemaVersion").intValue() == 1 && pin.required("libraryVersion").intValue() == 1)
        require(bytes.size == pin.required("bytes").intValue())
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        require(digest == pin.required("sha256").textValue()) { "Prototype SHA-256 mismatch" }
        val connection = DriverManager.getConnection("jdbc:sqlite::memory:") as SQLiteConnection
        try {
            connection.database.deserialize("main", bytes)
            connection.configureSafety()
            connection.createStatement().use { statement ->
                statement.execute("PRAGMA temp_store=MEMORY")
                statement.execute("PRAGMA query_only=ON")
            }
            require(connection.scalar("PRAGMA query_only") == "1")
            require(connection.scalar("PRAGMA trusted_schema") == "0")
            require(connection.scalar("PRAGMA foreign_keys") == "1")
            return connection
        } catch (failure: Exception) {
            connection.close()
            throw failure
        }
    }

    private fun checkCatalog(connection: Connection, pin: JsonNode) {
        require(connection.scalar("PRAGMA user_version") == pin.required("schemaVersion").asText())
        require(connection.scalar("PRAGMA integrity_check") == "ok")
        connection.createStatement().use { statement ->
            statement.executeQuery("PRAGMA foreign_key_check").use { require(!it.next()) }
            val counts = pin.required("counts")
            require(counts.isObject && counts.size() in 1..64)
            statement.executeQuery("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").use { rows ->
                val names = buildSet { while (rows.next()) add(rows.getString(1)) }
                require(names == counts.fieldNames().asSequence().toSet())
            }
            counts.fields().forEach { (name, count) ->
                require(name.matches(Regex("[a-z_]+")) && count.isInt && count.intValue() in 0..4096)
                require(connection.scalar("SELECT count(*) FROM \"$name\"") == count.asText())
            }
        }
        require(connection.scalar("SELECT sha256 FROM source") == pin.required("source").required("sha256").textValue())
        require(connection.scalar("SELECT edition FROM rules_reference") == pin.required("rules").required("edition").textValue())
        require(connection.scalar("SELECT code FROM rules_reference") == pin.required("rules").required("code").textValue())
    }
}

/** Exact one-value query used for bounded snapshot invariants; multiple or absent rows are invalid. */
private fun Connection.scalar(sql: String): String = createStatement().use { statement ->
    statement.executeQuery(sql).use { rows ->
        require(rows.next())
        val result = rows.getString(1)
        require(!rows.next())
        result
    }
}
