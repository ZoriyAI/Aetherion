package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import org.flywaydb.core.Flyway
import org.flywaydb.core.api.FlywayException
import java.nio.file.Files
import java.nio.file.Path
import java.sql.Connection
import java.sql.DriverManager

internal fun openSaves(path: Path, backupDirectory: Path, deferHistory: Boolean = true): Connection = storageOperation("saves.open") {
    val absolute = path.toAbsolutePath().normalize()
    Files.createDirectories(absolute.parent)
    val url = "jdbc:sqlite:${absolute.toUri()}"
    // Even a metadata-only writable SQLite connection can checkpoint and truncate a retained WAL on close.
    val inspect = inspectionUrl(absolute, url, deferHistory)
    val flyway = configureFlyway(inspect)
    val hasPendingMigrations = pendingMigrations(flyway)
    if (deferHistory && hasPendingMigrations && canDeferHistoryMigration(flyway)) {
        validateDeferredSchema(inspect, flyway)
        return@storageOperation DriverManager.getConnection("$url?mode=ro").also { it.configureSafety() }
    }
    backupBeforeSchemaUpgrade(url, absolute, backupDirectory, hasPendingMigrations)
    val schema = if (hasPendingMigrations && inspect != url) configureFlyway(url) else flyway
    verifyOrMigrate(schema, hasPendingMigrations)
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

private fun inspectionUrl(path: Path, url: String, deferHistory: Boolean): String =
    if (deferHistory && Files.isRegularFile(path) && Files.size(path) > 0L) "$url?mode=ro" else url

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

private fun canDeferHistoryMigration(flyway: Flyway): Boolean {
    val info = flyway.info()
    val pending = info.pending().map { it.version?.version }
    return when (info.current()?.version?.version) {
        "1" -> pending == listOf("2", "3", "4", "5", "6", "7", "8")
        "2" -> pending == listOf("3", "4", "5", "6", "7", "8")
        "3" -> pending == listOf("4", "5", "6", "7", "8")
        "4" -> pending == listOf("5", "6", "7", "8")
        "5" -> pending == listOf("6", "7", "8")
        "6" -> pending == listOf("7", "8")
        "7" -> pending == listOf("8")
        else -> false
    }
}

private fun validateDeferredSchema(url: String, flyway: Flyway) {
    try {
        Flyway.configure().dataSource(url, null, null).locations("classpath:db/migration")
            .target(flyway.info().current().version).cleanDisabled(true).load().validate()
    } catch (failure: FlywayException) {
        throw StorageFailure.Integrity("Deferred save schema validation failed", failure)
    }
}

internal fun hasCampaignHistory(connection: Connection): Boolean = connection.prepareStatement(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'campaign_events'",
).use { query -> query.executeQuery().use { it.next() } }

internal fun hasCampaignSessionBoundaries(connection: Connection): Boolean = connection.prepareStatement(
    "SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = 'assign_continued_campaign_session'",
).use { query -> query.executeQuery().use { it.next() } }

internal fun hasCampaignWeaponHistory(connection: Connection): Boolean = connection.prepareStatement(
    "SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = 'project_campaign_weapon_state'",
).use { query -> query.executeQuery().use { it.next() } }

internal fun hasCampaignPurchaseHistory(connection: Connection): Boolean = connection.prepareStatement(
    "SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = 'project_campaign_weapon_purchase'",
).use { query -> query.executeQuery().use { it.next() } }

private fun backupBeforeSchemaUpgrade(url: String, path: Path, backupDirectory: Path, pending: Boolean) {
    if (!pending || !Files.exists(path) || Files.size(path) == 0L) return
    DriverManager.getConnection(url).use { connection ->
        connection.configureSafety()
        backupDatabase(connection, backupDirectory)
    }
}

internal fun hasCampaignJourneyHistory(connection: Connection): Boolean = connection.prepareStatement(
    "SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = 'project_campaign_journey'",
).use { query -> query.executeQuery().use { it.next() } }
