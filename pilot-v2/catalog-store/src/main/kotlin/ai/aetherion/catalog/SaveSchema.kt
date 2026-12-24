package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.flywaydb.core.Flyway
import org.flywaydb.core.api.FlywayException
import java.nio.file.Files
import java.nio.file.Path
import java.sql.Connection
import java.sql.DriverManager

internal fun openSaves(path: Path, backupDirectory: Path): Connection = storageOperation("saves.open") {
    val absolute = path.toAbsolutePath().normalize()
    Files.createDirectories(absolute.parent)
    val url = "jdbc:sqlite:${absolute.toUri()}"
    DriverManager.getConnection(url).use { connection ->
        connection.configureSafety()
        if (Files.size(absolute) > 0) backupDatabase(connection, backupDirectory)
    }
    migrateSchema(url)
    DriverManager.getConnection(url).also { connection ->
        connection.configureSafety()
        connection.createStatement().use {
            it.execute("PRAGMA journal_mode = WAL")
            it.execute("PRAGMA synchronous = NORMAL")
        }
    }
}

private fun migrateSchema(url: String) {
    try {
        Flyway.configure()
            .dataSource(url, null, null)
            .locations("classpath:db/migration")
            .cleanDisabled(true)
            .load()
            .migrate()
    } catch (failure: FlywayException) {
        throw StorageFailure.Integrity("Save schema migration failed", failure)
    }
}
