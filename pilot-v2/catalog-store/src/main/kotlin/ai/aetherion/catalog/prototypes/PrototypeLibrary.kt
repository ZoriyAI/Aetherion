package ai.aetherion.catalog

import ai.aetherion.domain.StorageFailure
import java.util.logging.Level
import java.util.logging.Logger

/**
 * Approved versioned prototype data, loaded lazily from the packaged immutable SQLite snapshot.
 * No object definitions live in this adapter. An unavailable or invalid snapshot raises an explicit storage failure;
 * Kotlin lazy retries after failure. Resources, JDBC statements and the in-memory connection are always closed.
 */
object PrototypeLibrary {
    val spells: List<SpellPrototypeRow> by lazy {
        try {
            val pin = CatalogJsonFacts.node(resource("/prototypes-v1.json").toString(Charsets.UTF_8))
            PrototypeSnapshot.read(resource("/prototypes-v1.sqlite"), pin)
        } catch (failure: Exception) {
            Logger.getLogger(PrototypeLibrary::class.java.name).log(
                Level.SEVERE,
                "stage=prototype.load reason=${failure.javaClass.simpleName} outcome=retryable_failure",
            )
            throw StorageFailure.Integrity("Approved prototype library could not be loaded", failure)
        }
    }

    private fun resource(name: String): ByteArray = checkNotNull(javaClass.getResourceAsStream(name)) {
        "Prototype resource is absent"
    }.use { input ->
        input.readNBytes(1_048_577).also { require(it.size <= 1_048_576) { "Prototype resource exceeds bounded size" } }
    }
}
