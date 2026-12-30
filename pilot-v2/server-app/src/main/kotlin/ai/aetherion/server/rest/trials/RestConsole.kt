package ai.aetherion.server

import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.DieSides
import ai.aetherion.rules.DicePort
import java.nio.file.Files
import java.nio.file.Path
import java.security.SecureRandom

internal fun restConsole(args: Array<String>) {
    require(args.size >= 5) { "--rest catalog directory id start|read|spend|finish ..." }
    val directory = Files.createDirectories(Path.of(args[2]))
    SqliteCatalogAdapter(Path.of(args[1]), expectedCatalogHash()).use { catalog ->
        SqliteCampaignStorageAdapter(directory.resolve("rests.sqlite"), directory.resolve("backups")).use { storage ->
            val pin = CampaignCatalogPin(catalog.identity.snapshotSha256, catalog.identity.registrySha256)
            val result = restResult(args, storage, pin)
            println(snapshotJson.writeValueAsString(result))
        }
    }
}

private fun RestTrial.execute(id: CampaignId, args: Array<String>): RestView = when (args[4]) {
    "start" -> {
        require(args.size == 6)
        start(id, trialInput<RestSetup>(args[5]))
    }
    "read" -> {
        require(args.size == 5)
        read(id)
    }
    "spend" -> {
        require(args.size == 8)
        choose(id, args[5].toLong(), ActorId(args[6]), RestDecision.Spend(DieSides(args[7].toInt())))
    }
    "finish" -> {
        require(args.size == 7)
        choose(id, args[5].toLong(), ActorId(args[6]), RestDecision.Finish)
    }
    else -> error("Expected start, read, spend or finish")
}

private fun RestView.receipt(): Map<String, Any?> = mapOf(
    "revision" to revision,
    "hp" to rest.hp.value,
    "available" to rest.available.map { it.value },
    "lastDie" to last?.sides?.value,
    "lastRoll" to last?.face,
    "lastRecovered" to last?.recovered?.value,
    "closed" to closed,
)

private fun restResult(args: Array<String>, storage: SqliteCampaignStorageAdapter, pin: CampaignCatalogPin): Any {
    val random = SecureRandom()
    val dice = DicePort { random.nextInt(it.value) + 1 }
    val id = CampaignId(args[3])
    return if (args[4].startsWith("long-")) {
        LongRestTrial(storage, pin, dice).executeLong(id, args).receipt()
    } else {
        RestTrial(storage, pin, dice).execute(id, args).receipt()
    }
}
