package ai.aetherion.catalog

import com.fasterxml.jackson.databind.node.ObjectNode
import java.security.MessageDigest
import java.sql.Connection

/** Retained immutable resource is modified only inside an isolated memory database for negative checks. */
internal class PrototypeSnapshotFixture {
    val bytes = checkNotNull(javaClass.getResourceAsStream("/prototypes-v1.sqlite")).use { it.readBytes() }
    val pin = CatalogJsonFacts.node(
        checkNotNull(javaClass.getResourceAsStream("/prototypes-v1.json")).use { it.readBytes() }.toString(Charsets.UTF_8),
    )

    fun modified(vararg sql: String): Pair<ByteArray, ObjectNode> {
        val changed = PrototypeSnapshot.open(bytes, pin).use { connection ->
            executeChanges(connection, sql)
            connection.database.serialize("main")
        }
        val changedPin = pin.deepCopy<ObjectNode>()
        changedPin.put("bytes", changed.size)
        changedPin.put("sha256", MessageDigest.getInstance("SHA-256").digest(changed).joinToString("") { "%02x".format(it) })
        return changed to changedPin
    }

    private fun executeChanges(connection: Connection, sql: Array<out String>) {
        connection.createStatement().use { statement ->
            statement.execute("PRAGMA query_only=OFF")
            sql.forEach { statement.execute(it) }
        }
    }
}
