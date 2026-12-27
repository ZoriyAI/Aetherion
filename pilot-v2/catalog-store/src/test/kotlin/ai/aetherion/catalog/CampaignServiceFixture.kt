package ai.aetherion.catalog

import ai.aetherion.domain.CampaignEvent
import ai.aetherion.domain.CampaignStoragePort
import ai.aetherion.domain.ObjectVersion
import java.nio.file.Files
import java.nio.file.Path

internal fun serviceOperation(revision: Long) = revision.toString(16).padStart(32, '0')
internal fun serviceKey(revision: Long = 2) = "service:${serviceOperation(revision)}"
internal fun serviceImage(
    rate: String = "SKILLED",
    client: String = "hero:p1",
    asset: String = if (rate ==
        "UNTRAINED"
    ) {
        ""
    } else {
        "river boat"
    },
) = """{"client":"$client","person":"River guide","work":"Guide us for one day","asset":"$asset","rate":"$rate"}"""
internal fun serviceContact(revision: Long = 2, rate: String = "SKILLED", client: String = "hero:p1") =
    ObjectVersion(serviceKey(revision), "SERVICE_CONTACT", null, "resident:opening", serviceImage(rate, client))
internal fun hireImage(price: Long = 200, minute: Long = 120) = """{"minute":$minute,"priceCp":$price}"""
internal fun serviceHire(revision: Long = 3, contact: String = serviceKey(), price: Long = 200) =
    ObjectVersion("hire:${serviceOperation(revision)}", "HIRE", null, contact, hireImage(price))

internal fun serviceEvent(revision: Long, verb: String, objects: List<ObjectVersion>, seat: String = "p1"): CampaignEvent =
    historyEvent(revision, verb, objects = objects).copy(operation = serviceOperation(revision), seat = seat)

internal fun appendService(
    storage: CampaignStoragePort,
    revision: Long,
    objects: List<ObjectVersion>,
    verb: String = "SPEAK",
    seat: String = "p1",
) {
    val save = sampleSave().copy(stateVersion = revision)
    storage.transaction {
        it.save(save, revision - 1)
        it.appendEvent(save.campaignId, serviceEvent(revision, verb, objects, seat))
    }
}

internal fun withServiceCampaign(action: (Path, SqliteCampaignStorageAdapter) -> Unit) {
    val path = Files.createTempDirectory(serviceTestRoot(), "service-").resolve("save.sqlite")
    SqliteCampaignStorageAdapter(path, path.resolveSibling("backups")).use { storage ->
        val save = sampleSave().copy(stateVersion = 1)
        val heroes = (2..4).map { journeyHero().copy(key = "hero:p$it") }
        storage.transaction {
            it.save(save)
            it.appendEvent(save.campaignId, historyEvent(1, "CREATE", objects = journeyObjects() + heroes))
        }
        action(path, storage)
    }
}

internal fun serviceTestRoot(): Path = Path.of(System.getProperty("aetherion.root"))
    .resolve("../../services/sql/db").toAbsolutePath().normalize().also { Files.createDirectories(it) }
