package ai.aetherion.server

import ai.aetherion.catalog.SqliteCampaignStorageAdapter
import ai.aetherion.catalog.SqliteCatalogAdapter
import ai.aetherion.domain.ActorId
import ai.aetherion.domain.CampaignCatalogPin
import ai.aetherion.domain.CampaignId
import ai.aetherion.domain.FactKey
import ai.aetherion.domain.TurnId
import java.nio.file.Files
import java.nio.file.Path

/** Isolated diagnostic fixture only. A reviewed result is supplied separately from the player's words. */
@JvmRecord
internal data class DraftVariant(val idea: WorldIdea, val roots: Set<String>)

@JvmRecord
internal data class SceneSetup(val draft: TableDraft, val variants: List<DraftVariant>, val plans: List<ProcessRecord>)

@JvmRecord
internal data class SpokenTurn(val turn: String, val kind: SpeechKind, val words: String, val outcome: ReviewedOutcome?)

internal fun situationConsole(args: Array<String>) {
    require(args.size >= 5) { "--situation catalog directory campaign create|fork|exchange|review|recall ..." }
    val id = CampaignId(args[3])
    val root = Files.createDirectories(Path.of(args[2]))
    SqliteCatalogAdapter(Path.of(args[1]), expectedCatalogHash()).use { catalog ->
        val pin = CampaignCatalogPin(catalog.identity.snapshotSha256, catalog.identity.registrySha256)
        SqliteCampaignStorageAdapter(root.resolve("situations.sqlite"), root.resolve("backups")).use { storage ->
            val trial = SituationTrial(storage, pin)
            invokeTrial(trial, id, args)
        }
    }
}

private fun invokeTrial(trial: SituationTrial, id: CampaignId, args: Array<String>) {
    when (args[4]) {
        "create" -> createTrial(trial, id, args)
        "fork" -> {
            require(args.size == 7)
            trial.fork(id, CampaignId(args[6]), args[5].toLong())
        }
        "recall" -> {
            require(args.size == 6)
            showRecall(trial.read(id).recall(ActorId(args[5])))
        }
        "journal", "chain", "tell" -> testimonyConsole(trial, id, args)
        "review" -> reviewConsole(trial, id, args)
        "exchange" -> {
            require(args.size == 8)
            val input = trialInput<SpokenTurn>(args[7])
            val statement = Statement(ActorId(args[6]), TurnId(input.turn), input.kind, input.words)
            showRecall(trial.exchange(id, statement, args[5].toLong(), input.outcome))
        }
        else -> error("Expected create, fork, exchange, review, recall, journal, chain or tell")
    }
}

private fun createTrial(trial: SituationTrial, id: CampaignId, args: Array<String>) {
    require(args.size in 6..7)
    val setup = trialInput<SceneSetup>(args[5])
    val draft = setup.variants.fold(setup.draft) { state, variant ->
        state.deriveOpening(variant.idea, variant.roots.map(::FactKey).toSet())
    }
    trial.create(id, draft, setup.plans, args.getOrNull(6)?.let { trialInput<ContactBook>(it) })
}

internal inline fun <reified T> trialInput(file: String): T {
    val path = Path.of(file)
    require(Files.size(path) in 1..65536)
    return trialJson.readValue(Files.readString(path), T::class.java)
}

private fun showRecall(view: Recall) {
    val events = view.episodes.map { mapOf("turn" to it.turn.raw, "fact" to it.fact.raw) }
    println(snapshotJson.writeValueAsString(mapOf("events" to events, "ownPromises" to view.ownPromises)))
}
