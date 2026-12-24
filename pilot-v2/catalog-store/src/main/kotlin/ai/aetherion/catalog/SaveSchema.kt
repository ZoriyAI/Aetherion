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
    val flyway = configureFlyway(url)
    val hasPendingMigrations = pendingMigrations(flyway)
    if (hasPendingMigrations && Files.exists(absolute) && Files.size(absolute) > 0) {
        DriverManager.getConnection(url).use { connection ->
            connection.configureSafety()
            backupDatabase(connection, backupDirectory)
        }
    }
    verifyOrMigrate(flyway, hasPendingMigrations)
    DriverManager.getConnection(url).also { connection ->
        connection.configureSafety()
        connection.createStatement().use {
            it.execute("PRAGMA journal_mode = WAL")
            it.execute("PRAGMA synchronous = NORMAL")
        }
    }
}

private fun configureFlyway(url: String): Flyway = Flyway.configure()
    .dataSource(url, null, null)
    .locations("classpath:db/migration")
    .cleanDisabled(true)
    .load()

private fun pendingMigrations(flyway: Flyway): Boolean = try {
    flyway.info().pending().isNotEmpty()
} catch (failure: FlywayException) {
    throw StorageFailure.Integrity("Save schema inspection failed", failure)
}

private fun verifyOrMigrate(flyway: Flyway, pending: Boolean) {
    try {
        if (pending) flyway.migrate() else flyway.validate()
    } catch (failure: FlywayException) {
        throw StorageFailure.Integrity("Save schema validation or migration failed", failure)
    }
}
