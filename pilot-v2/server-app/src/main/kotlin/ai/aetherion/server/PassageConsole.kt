package ai.aetherion.server

import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.rules.CombatEngine
import ai.aetherion.rules.DicePort
import ai.aetherion.rules.ReviewedBlueprints
import java.nio.file.Files
import java.nio.file.Path
import java.security.SecureRandom

/** Local referee verification. No network entry and no raw journal in the receipt. */
internal fun passageConsole(args: Array<String>) {
    require(args.size >= 5) { "--passage catalog directory campaign start|read|decide ..." }
    withPassage(args) { trial, _ ->
        val result = executePassage(trial, CampaignId(args[3]), args)
        println(snapshotJson.writeValueAsString(result.refereeReceipt()))
    }
}

internal fun withPassage(args: Array<String>, run: (RouteTrial, SqliteCampaignStorageAdapter) -> Unit) {
    val directory = Files.createDirectories(Path.of(args[2]))
    SqliteCatalogAdapter(Path.of(args[1]), expectedCatalogHash()).use { catalog ->
        SqliteCampaignStorageAdapter(directory.resolve("passages.sqlite"), directory.resolve("backups")).use { store ->
            val pin = CampaignCatalogPin(catalog.identity.snapshotSha256, catalog.identity.registrySha256)
            val random = SecureRandom()
            val engine = { rolls: DicePort -> CombatEngine(catalog, ReviewedBlueprints { null }, rolls) }
            val trial = RouteTrial(store, pin, engine, DicePort { random.nextInt(it.value) + 1 })
            run(trial, store)
        }
    }
}

private fun executePassage(trial: RouteTrial, id: CampaignId, args: Array<String>): RouteReadback = when (args[4]) {
    "start" -> {
        require(args.size == 6)
        val input = Path.of(args[5])
        require(Files.size(input) in 1..65536)
        trial.start(id, trialJson.readValue(Files.readString(input), RouteRecord::class.java))
    }
    "read" -> {
        require(args.size == 5)
        trial.read(id)
    }
    "decide" -> {
        require(args.size == 8)
        trial.decide(id, args[5].toLong(), ActorId(args[6]), RouteChoice.valueOf(args[7]))
    }
    else -> error("Expected start, read or decide")
}

private fun RouteReadback.refereeReceipt(): Map<String, Any?> {
    val unit = progress.state.fighters.getValue(progress.order.mover)
    return mapOf(
        "revision" to revision,
        "steps" to progress.cursor,
        "completed" to progress.completed,
        "stopped" to progress.stopped,
        "waitingFor" to progress.waitingFor?.raw,
        "choice" to when {
            progress.state.window != null -> "REACTION"
            progress.state.awaitingConcentration != null -> "CONCENTRATION_SAVE"
            else -> null
        },
        "remainingFeet" to unit.movementLeft,
        "hp" to unit.actor.hp.value,
    )
}
