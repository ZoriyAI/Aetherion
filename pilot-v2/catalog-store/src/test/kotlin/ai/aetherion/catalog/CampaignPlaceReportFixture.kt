package ai.aetherion.catalog

import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.ObjectVersion
import java.nio.file.Files
import java.nio.file.Path

internal fun placeReport(revision: Long = 2, state: String = reportImage(), parent: String = "resident:opening") =
    ObjectVersion("report:operation-$revision", "PLACE_REPORT", null, parent, state)

internal fun reportImage(source: String = "BEFORE", minute: Long = -60, opportunity: String = "") =
    """{"place":"place:origin","minute":$minute,"source":"$source","account":"The bridge was repaired","opportunity":"$opportunity"}"""

internal fun appendReport(storage: CampaignStoragePort, revision: Long, reports: List<ObjectVersion>, verb: String = "CONFIRM") {
    val save = sampleSave().copy(stateVersion = revision)
    storage.transaction {
        it.save(save, revision - 1)
        it.appendEvent(save.campaignId, historyEvent(revision, verb, objects = reports))
    }
}

internal fun withReportCampaign(action: (Path, SqliteCampaignStorageAdapter) -> Unit) {
    val path = Files.createTempDirectory(reportTestRoot(), "report-").resolve("save.sqlite")
    SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
        val save = sampleSave().copy(stateVersion = 1)
        storage.transaction {
            it.save(save)
            it.appendEvent(save.campaignId, historyEvent(1, "CREATE", objects = journeyObjects()))
        }
        action(path, storage)
    }
}

internal fun reportTestRoot(): Path = Path.of(System.getProperty("aetherion.root"))
    .resolve("../../historywork/catalog/db").toAbsolutePath().normalize().also { Files.createDirectories(it) }
