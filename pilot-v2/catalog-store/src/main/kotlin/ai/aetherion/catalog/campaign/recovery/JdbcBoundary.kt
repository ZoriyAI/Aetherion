package ai.aetherion.catalog

import ai.aetherion.domain.Sha256
import ai.aetherion.domain.StorageFailure
import java.io.IOException
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest
import java.sql.Connection
import java.sql.SQLException

internal fun <T> storageOperation(operation: String, action: () -> T): T = try {
    action()
} catch (failure: SQLException) {
    throw StorageFailure.Unavailable(operation, failure)
} catch (failure: IOException) {
    throw StorageFailure.Unavailable(operation, failure)
}

internal fun fileHash(path: Path): Sha256 {
    val digest = MessageDigest.getInstance("SHA-256")
    Files.newInputStream(path).use { input ->
        val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
        var read = input.read(buffer)
        while (read != -1) {
            digest.update(buffer, 0, read)
            read = input.read(buffer)
        }
    }
    return Sha256(digest.digest().joinToString("") { "%02x".format(it) })
}

internal fun Connection.configureSafety() {
    createStatement().use { statement ->
        statement.execute("PRAGMA foreign_keys = ON")
        statement.execute("PRAGMA trusted_schema = OFF")
        statement.execute("PRAGMA busy_timeout = 5000")
    }
}
