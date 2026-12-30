package ai.aetherion.catalog

import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.ObjectVersion
import java.nio.file.Files
import java.nio.file.Path

internal fun workOrder(
    revision: Long = 4,
    hire: Long = 3,
    minute: Long = 120,
    minutes: Long = 10,
    recipient: String = "resident:opening",
) = ObjectVersion(
    "work:${serviceOperation(revision)}",
    "WORK_ORDER",
    null,
    "hire:${serviceOperation(hire)}",
    """{"recipient":"$recipient","minute":$minute,"minutes":$minutes}""",
)

internal fun workResult(order: Long = 4, minute: Long = 130, status: String = "DONE") = ObjectVersion(
    "result:${serviceOperation(order)}",
    "WORK_RESULT",
    null,
    "work:${serviceOperation(order)}",
    """{"minute":$minute,"status":"$status"}""",
)

internal fun appendWork(
    storage: CampaignStoragePort,
    revision: Long,
    objects: List<ObjectVersion>,
    minute: Long = 120,
    verb: String = "CONFIRM",
    seat: String = "p1",
) {
    val save = sampleSave().copy(stateVersion = revision)
    storage.transaction {
        it.save(save, revision - 1)
        it.appendEvent(
            save.campaignId,
            serviceEvent(revision, verb, objects, seat).copy(delta = """{"worldMinute":$minute}"""),
        )
    }
}

internal fun withWorkCampaign(implicitOpening: Boolean = false, action: (Path, SqliteCampaignStorageAdapter) -> Unit) {
    val directory = Path.of(System.getProperty("aetherion.root")).resolve("../../duties/sql/db").toAbsolutePath().normalize()
    Files.createDirectories(directory)
    val path = Files.createTempDirectory(directory, "work-").resolve("save.sqlite")
    SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
        val save = sampleSave().copy(stateVersion = 1)
        storage.transaction {
            it.save(save)
            it.appendEvent(save.campaignId, serviceEvent(1, "CREATE", workInitialObjects(implicitOpening)))
        }
        appendService(storage, 2, listOf(serviceContact()))
        appendService(storage, 3, listOf(serviceHire()), "CONFIRM")
        action(path, storage)
    }
}

private fun workInitialObjects(implicitOpening: Boolean): List<ObjectVersion> = if (implicitOpening) {
    listOf(
        journeyPlace("place:opening"),
        journeyResident().copy(parent = "place:opening"),
        journeyHero().copy(state = "{}"),
        journeyHero().copy(key = "hero:p2", state = "{}"),
    )
} else {
    journeyObjects() + journeyHero().copy(key = "hero:p2")
}
