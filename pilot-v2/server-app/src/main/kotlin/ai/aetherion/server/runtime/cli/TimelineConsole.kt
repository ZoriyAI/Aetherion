package ai.aetherion.server

import ai.aetherion.catalog.readCampaignArchive
import ai.aetherion.domain.CampaignId
import java.nio.file.Path

/** Local operator only. This command cannot dispatch a turn, invoke a model, migrate or resume the table. */
internal fun timelineConsole(args: Array<String>) {
    require(args.size in 2..4) { "--campaign-timeline campaign.sqlite [head|revision] [object-key]" }
    val archive = readCampaignArchive(Path.of(args[1]), CampaignId("table"))
    val save = archive.save
    require(save.saveSchemaVersion == 1 && save.engineVersion == "campaign-v5") { "Expected a campaign-v5 save" }
    val current = CampaignDelta.decodeCurrent(save.payload)
    require(current.base.revision == save.stateVersion)
    CampaignDelta.verifyHead(archive.events.last().delta, current)
    val through = when (val selector = args.getOrNull(2)) {
        null, "head" -> save.stateVersion
        else -> selector.toLong()
    }
    val key = args.getOrNull(3)
    val report = campaignTimeline(archive.events, through, key)
    val included = archive.events.filter { event -> event.revision <= through && (key == null || event.objects.any { it.key == key }) }
    require(included.isNotEmpty()) { "No event for that object in this interval" }
    val revisions = included.map { it.revision }.toSet()
    val metadata = mapOf(
        "gameId" to archive.gameId,
        "catalogHash" to save.pin.snapshotSha256.raw,
        "stamps" to archive.stamps.filter { it.revision in revisions },
    )
    println(trialJson.writeValueAsString(metadata + report))
}
