package ai.aetherion.catalog

import ai.aetherion.domain.Sha256
import ai.aetherion.domain.StorageFailure
import org.sqlite.SQLiteConnection
import java.nio.file.Files
import java.nio.file.Path
import java.sql.Connection
import java.util.UUID

data class BackupReceipt(val path: Path, val sha256: Sha256)

internal fun backupDatabase(connection: Connection, directory: Path): BackupReceipt = storageOperation("saves.backup") {
    Files.createDirectories(directory)
    val destination = directory.resolve("saves-${UUID.randomUUID()}.sqlite")
    Files.createFile(destination)
    val sqlite = connection.unwrap(SQLiteConnection::class.java)
    val status = sqlite.database.backup("main", destination.toAbsolutePath().toString(), null)
    if (status != 0) throw StorageFailure.Integrity("SQLite backup failed: $status")
    val receipt = BackupReceipt(destination, fileHash(destination))
    if (!destination.toFile().setReadOnly()) throw StorageFailure.Integrity("Cannot protect backup from writes")
    receipt
}
