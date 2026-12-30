package ai.aetherion.catalog

import java.nio.file.Path
import java.sql.Connection
import java.sql.DriverManager

internal fun queryTestText(path: Path, sql: String): String = DriverManager.getConnection("jdbc:sqlite:${path.toUri()}").use { connection ->
    queryTestText(connection, sql)
}

internal fun queryTestText(connection: Connection, sql: String): String = connection.createStatement().use { statement ->
    statement.executeQuery(sql).use { rows ->
        rows.next()
        rows.getString(1)
    }
}
