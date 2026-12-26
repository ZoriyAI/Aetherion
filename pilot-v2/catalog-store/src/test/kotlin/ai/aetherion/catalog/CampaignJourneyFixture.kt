package ai.aetherion.catalog

import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.ObjectVersion
import java.nio.file.Files
import java.nio.file.Path

internal fun journeyPlace(key: String = "place:origin") = ObjectVersion(key, "PLACE", null, null, "{}")
internal fun journeyResident() = ObjectVersion("resident:opening", "RESIDENT", null, "place:origin", "{}")
internal fun journeyHero(place: String = "place:origin") = ObjectVersion("hero:p1", "HERO", null, null, """{"place":"$place"}""")
internal fun journeyRoute(state: String = """{"to":"place:next","feet":600}""") =
    ObjectVersion("route:one", "ROUTE", null, "place:origin", state)
internal fun journeyAid(state: String = """{"helper":"hero:p1","place":"place:origin","words":"I help gather the papers"}""") =
    ObjectVersion("aid:one", "AID", null, "resident:opening", state)
internal fun journeyObjects() = listOf(journeyPlace(), journeyPlace("place:next"), journeyResident(), journeyHero())

internal fun appendJourney(storage: CampaignStoragePort, revision: Long, objects: List<ObjectVersion>, verb: String = "CONFIRM") {
    val save = sampleSave().copy(stateVersion = revision)
    storage.transaction {
        it.save(save, revision - 1)
        it.appendEvent(save.campaignId, historyEvent(revision, verb, objects = objects))
    }
}

internal fun withJourneyCampaign(action: (Path, SqliteCampaignStorageAdapter) -> Unit) {
    val directory = Path.of(System.getProperty("aetherion.root")).resolve("../../walk/db").toAbsolutePath().normalize()
    Files.createDirectories(directory)
    val path = Files.createTempDirectory(directory, "journey-").resolve("save.sqlite")
    SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
        val save = sampleSave().copy(stateVersion = 1)
        storage.transaction {
            it.save(save)
            it.appendEvent(save.campaignId, historyEvent(1, "CREATE", objects = journeyObjects()))
        }
        action(path, storage)
    }
}
